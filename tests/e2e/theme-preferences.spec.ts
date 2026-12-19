import { test, expect } from "./support/mobileTest";

const routes = [
  {
    id: 'theme-page',
    name: 'Arbete',
    segments: [{
      id: 'theme-segment',
      line: '76',
      lineName: '76',
      direction: { code: 1, destination: 'Norra Hammarbyhamnen', stopPointId: '' },
      fromStop: { id: 'from', name: 'Lindarängsvägen', siteId: '100' },
      toStop: { id: 'to', name: 'Norra Hammarbyhamnen', siteId: '456' },
      transportType: 'bus',
    }],
  },
];

test.describe('theme preferences', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/*.integration.sl.se/**', async route => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ departures: [] }) });
    });
    await page.addInitScript((seededRoutes) => {
      if (!localStorage.getItem('nasta_routes')) localStorage.setItem('nasta_routes', JSON.stringify(seededRoutes));
      if (!localStorage.getItem('nasta_settings')) localStorage.setItem('nasta_settings', JSON.stringify({ theme: 'system', language: 'en' }));
    }, routes);
    await page.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  });

  test('applies explicit Light and Dark preferences', { tag: "@mobile-core" }, async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('nasta_settings', JSON.stringify({ theme: 'light', language: 'en' })));
    await page.reload();
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('light');

    await page.evaluate(() => localStorage.setItem('nasta_settings', JSON.stringify({ theme: 'dark', language: 'en' })));
    await page.reload();
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('dark');
  });

  test('follows the operating system in System mode', { tag: "@mobile-core" }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('light');
  });

  test('switches Classic and Viola in Settings and retains the choice after reload', { tag: "@mobile-core" }, async ({ page }) => {
    const root = page.locator('html');
    const activePage = page.locator('.page-slot:not([aria-hidden="true"])');
    await expect(root).toHaveAttribute('data-design', 'classic');
    await expect(activePage.locator('h1')).toHaveText('Arbete');
    await expect(page.locator('.primary-dock').getByRole('button')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await page.getByRole('button', { name: /^Viola / }).click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await expect(root).toHaveAttribute('data-design', 'viola');
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Close settings' }).click();
    await expect(activePage.locator('h1')).toHaveText('Arbete');
    await expect(page.locator('.primary-dock')).toBeVisible();
    await page.reload();
    await expect(root).toHaveAttribute('data-design', 'viola');
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await expect(page.getByRole('button', { name: /^Viola / })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Classic / }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await expect(activePage.locator('h1')).toHaveText('Arbete');
    await expect(page.locator('.primary-dock').getByRole('button')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => root.evaluate(el => getComputedStyle(el).getPropertyValue('--bg').trim())).toBe('#111211');
  });

  test('Viola follows System appearance and keeps saved pages reachable', { tag: "@mobile-core" }, async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await page.getByRole('button', { name: /^Viola / }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.locator('.primary-dock').getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page.locator('.nearby-surface')).toBeVisible();
    await page.locator('.primary-dock').getByRole('button', { name: 'Departures' }).click();
    await expect(page.locator('.page-slot:not([aria-hidden="true"]) h1')).toHaveText('Arbete');
    await page.getByRole('button', { name: 'Manage pages' }).click();
    await expect(page.getByRole('region', { name: 'Manage pages', exact: true })).toBeVisible();
  });
});
