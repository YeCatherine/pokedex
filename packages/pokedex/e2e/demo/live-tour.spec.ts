import { expect, test, type Page } from '@playwright/test';
import { caption, hold, still } from './caption';

// Lazy images below the viewport won't load until the user scrolls.
// A bundled placeholder must never count as successful artwork.
async function artworkReady(page: Page, selector: string) {
  await expect
    .poll(() =>
      page.locator(selector).evaluateAll((images) => {
        const visible = images.filter((image) => {
          const rect = image.getBoundingClientRect();
          return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0;
        });
        return (
          visible.length > 0 &&
          visible.every((image) => {
            const img = image as HTMLImageElement;
            return (
              img.complete &&
              img.naturalWidth > 0 &&
              img.currentSrc.startsWith('https://raw.githubusercontent.com/PokeAPI/sprites/')
            );
          })
        );
      })
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pokedex.demoTour', 'done');
    localStorage.setItem('pokedex-theme', 'dark');
  });
});

test('real Pokémon product tour', async ({ page }, info) => {
  // Start each clip only after the page is ready, so network delays stay out of the tour.
  const scene = async (step: number, title: string, text: string, action?: () => Promise<void>) => {
    await caption(page, step, 6, title, text);
    await page.evaluate(() => document.fonts.ready);
    await page.screencast.start({ path: info.outputPath(step + '.webm'), size: { width: 1280, height: 800 } });
    await hold(page, 900);
    await action?.();
    await hold(page, 1900);
    await page.screencast.stop();
  };

  const explore = async () => {
    await page.goto('');
    await expect(page.locator('main .pokemon-card').nth(11)).toBeVisible();
    await page.locator('.results').evaluate((el) => {
      const header = document.querySelector('header')!.getBoundingClientRect();
      window.scrollBy({ top: el.getBoundingClientRect().top - header.bottom - 16, behavior: 'instant' });
    });
    await artworkReady(page, '.pokemon-card img');
  };
  await explore();
  await scene(1, 'Explore', 'Search the Pokédex by name, number or description.', async () => {
    await page.getByRole('searchbox', { name: 'Search species' }).pressSequentially('pikachu', { delay: 125 });
    await expect(page.locator('main .pokemon-card').getByRole('link', { name: /^pikachu$/i })).toBeVisible();
    await artworkReady(page, '.pokemon-card img');
  });

  await page.goto('describe?q=yellow%20mouse');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link', { name: /^pikachu$/i })).toBeVisible();
  await artworkReady(page, '.describe-result__img');
  await scene(2, 'Describe it', 'Forgot the name? Try “yellow mouse” and see why each result matches.');

  await page.goto('pokemon/pikachu');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pikachu');
  await artworkReady(page, '.detail-hero img');
  await scene(
    3,
    'Save a favourite',
    'Check stats and evolution, then capture a Pokémon for your collection.',
    async () => {
      const capture = page.locator('.detail-hero').getByRole('button', { name: 'Capture pikachu' });
      await capture.click();
      await expect(capture).toHaveAttribute('aria-pressed', 'true');
    }
  );

  await page.goto('compare?names=bulbasaur,charmander,squirtle');
  await expect(page.getByRole('table', { name: /^Comparing/ })).toBeVisible();
  await expect(page.locator('main thead th a')).toHaveCount(3);
  await expect(page.locator('main tfoot td').nth(2)).toHaveText(/\d+/);
  await expect(page.locator('.compare-slot__img')).toHaveCount(3);
  await artworkReady(page, '.compare-slot__img');
  await scene(4, 'Compare', 'See how the three starters stack up by type and base stats.', async () => {
    await page.locator('.compare-table').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  });

  await page.goto('collection');
  const saved = page.locator('main .pokemon-grid .pokemon-name');
  await expect(saved).toHaveText(['pikachu']);
  await page.reload();
  await expect(saved).toHaveText(['pikachu']);
  await artworkReady(page, '.pokemon-card img');
  await scene(5, 'Collection', 'Your picks are saved on this device, even after you reload.');

  await explore();
  await scene(6, 'Light and dark themes', 'Switch themes from the menu at any time.', async () => {
    await page.getByRole('banner').getByRole('button', { name: 'More options' }).click();
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Light' }).check();
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).toHaveAttribute('data-forma-theme', 'light');
  });
});

test('live gallery on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('');
  await expect(page.getByText('Live demo', { exact: true })).toBeVisible();
  await expect(page.locator('.spotlight__types')).not.toBeEmpty();
  await artworkReady(page, '.spotlight__image');
  await page.locator('.spotlight').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 84));
  await still(page, 'live-phone-explore');

  await page.goto('describe?q=yellow%20mouse');
  await expect(page.locator('.describe-results')).toContainText('pikachu');
  await artworkReady(page, '.describe-result__img');
  await still(page, 'live-phone-describe');

  await page.goto('pokemon/charizard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Charizard');
  await expect(page.getByText('Live demo', { exact: true })).toBeVisible();
  await page.locator('.detail-hero').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 84));
  await artworkReady(page, '.detail-hero img');
  await still(page, 'live-phone-detail');

  await page.goto('compare?names=bulbasaur,charmander,squirtle');
  await expect(page.locator('main thead th a')).toHaveCount(3);
  await expect(page.getByText('Live demo', { exact: true })).toBeVisible();
  await page.locator('main').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 70));
  await expect(page.locator('.compare-slot__img')).toHaveCount(3);
  await artworkReady(page, '.compare-slot__img');
  await still(page, 'live-phone-compare');
});

test('live gallery guided tour', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('?tour=1');
  const tour = page.getByRole('alertdialog');
  await expect(tour).toContainText('PokéAPI');
  for (const title of [/Smart search/, /^Explore$/, /Creature cards/]) {
    await tour.getByRole('button', { name: 'Next' }).click();
    await expect(tour).toHaveAccessibleName(title);
  }
  await expect(page.locator('.react-joyride__floater')).toHaveCSS('opacity', '1');
  await expect(page.locator('.pokemon-card').first()).toBeInViewport({ ratio: 0.95 });
  await artworkReady(page, '.pokemon-card img');
  await still(page, 'live-guided-tour');
});
