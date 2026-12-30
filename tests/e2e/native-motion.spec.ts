import { expect, test } from "./support/mobileTest";
import { type Page } from "@playwright/test";
import { emitTouch, readOffset } from './support/motion';
import type { TestPage } from './support/commuterApp';

test.use({ hasTouch: true });

const pages: TestPage[] = [
  {
    id: 'native-motion-a', name: 'Morning', segments: [{
      id: 'native-motion-a-segment', line: '14', lineName: '14',
      direction: { code: 1, destination: 'Mörby centrum', stopPointId: '' },
      fromStop: { id: 'native-motion-a-from', name: 'T-Centralen', siteId: '100' },
      toStop: { id: 'native-motion-a-to', name: 'Mörby centrum', siteId: '456' }, transportType: 'metro',
    }],
  },
  {
    id: 'native-motion-b', name: 'Afternoon', segments: [{
      id: 'native-motion-b-segment', line: '13', lineName: '13',
      direction: { code: 1, destination: 'Ropsten', stopPointId: '' },
      fromStop: { id: 'native-motion-b-from', name: 'Slussen', siteId: '101' },
      toStop: { id: 'native-motion-b-to', name: 'Ropsten', siteId: '457' }, transportType: 'metro',
    }],
  },
  {
    id: 'native-motion-c', name: 'Evening', segments: [{
      id: 'native-motion-c-segment', line: '76', lineName: '76',
      direction: { code: 1, destination: 'Norra Hammarbyhamnen', stopPointId: '' },
      fromStop: { id: 'native-motion-c-from', name: 'Kungsträdgården', siteId: '102' },
      toStop: { id: 'native-motion-c-to', name: 'Hammarby Sjöstad', siteId: '458' }, transportType: 'bus',
    }],
  },
];

async function mockTransit(page: Page): Promise<{ delayFutureDepartures(): void }> {
  let futureDepartureDelay = 0;
  await page.route('**/*.integration.sl.se/**', async (route) => {
    const url = route.request().url();
    if (url.includes('departures')) {
      if (futureDepartureDelay) await new Promise((resolve) => setTimeout(resolve, futureDepartureDelay));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ departures: [{
          line: { designation: '14' }, direction_code: 1, destination: 'Mörby centrum', display: '5 min',
          expected: new Date(Date.now() + 5 * 60_000).toISOString(),
        }] }),
      });
      return;
    }
    if (url.includes('/v1/sites') || url.includes('deviations') || url.includes('messages')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    await route.continue();
  });
  await page.route('https://journeyplanner.integration.sl.se/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ locations: [], trips: [] }) }),
  );
  return { delayFutureDepartures: () => { futureDepartureDelay = 750; } };
}

async function openMotionApp(page: Page, seededPages = pages, useTestClock = true, design = 'classic'): Promise<{ delayFutureDepartures(): void }> {
  const transit = await mockTransit(page);
  await page.addInitScript(({ seededPages, design }) => {
    const releaseSeen = localStorage.getItem('nasta_release_seen');
    localStorage.clear();
    if (releaseSeen) localStorage.setItem('nasta_release_seen', releaseSeen);
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'light', design }));
    localStorage.setItem('nasta_routes', JSON.stringify(seededPages));
  }, { seededPages, design });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  if (design === 'viola') await expect(page.locator('.primary-dock')).toBeVisible();
  else await expect(page.getByRole('heading', { name: seededPages[0].name })).toBeVisible();
  if (useTestClock) await page.clock.install();
  return transit;
}

test.describe('native motion regressions', () => {
  test('gives the Viola dock visible labels and accessible names', async ({ page }) => {
    await openMotionApp(page, [pages[0]], true, 'viola');
    const dock = page.locator('.primary-dock');
    await expect(dock.locator('button span')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
    await expect(dock.getByRole('button', { name: 'Departures', exact: true })).toBeVisible();
    await expect(dock.getByRole('button', { name: 'Map', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toBeVisible();
  });

  for (const selector of ['.primary-dock button:first-child', '.page-slot .card-main']) {
    test(`a resting Viola tap does not start page navigation on ${selector}`, async ({ page }) => {
      await openMotionApp(page, [pages[0]], true, 'viola');
      await emitTouch(page, selector, 'touchstart', 100, 300);
      await page.clock.runFor(16);
      expect(await page.locator('.deck-moving').count()).toBe(0);
      expect(await page.locator('.nearby-viewport').count()).toBe(0);
      await emitTouch(page, selector, 'touchend', 100, 300);
    });
  }

  test('Viola dock selections are usable immediately and can be reversed by touch', async ({ page }) => {
    await openMotionApp(page, [pages[0]], true, 'viola');
    const nearby = page.locator('.primary-dock').getByRole('button', { name: 'Map', exact: true });
    const home = page.locator('.primary-dock').getByRole('button', { name: 'Departures', exact: true });
    const selectedColor = await home.evaluate(element => getComputedStyle(element).backgroundColor);
    await nearby.tap();
    await page.clock.runFor(16);
    expect(await nearby.getAttribute('aria-current')).toBe('page');
    expect(await nearby.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(selectedColor);
    expect(await page.locator('.nearby-viewport').getAttribute('inert')).toBeNull();
    await home.tap();
    await page.clock.runFor(16);
    expect(await home.getAttribute('aria-current')).toBe('page');
    await page.locator('.page-slot .card-main').tap();
    await expect(page.locator('.page-slot .card-main')).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Manage pages', exact: true }).tap();
    await expect(page.getByRole('region', { name: 'Manage pages', exact: true })).toBeVisible();
  });

  test('keeps the editor reachable from Departures without opening it from the map', async ({ page }) => {
    await openMotionApp(page, [pages[0]], false, 'viola');
    const dock = page.getByRole('navigation', { name: 'Page navigation' });
    const nearby = dock.getByRole('button', { name: 'Map', exact: true });
    const manage = page.getByRole('button', { name: 'Manage pages', exact: true });
    const editor = page.getByRole('region', { name: 'Manage pages', exact: true });
    const originalDock = await dock.elementHandle();
    const bounds = await dock.boundingBox();
    async function swipe(selector: string, from: number, to: number) {
      await emitTouch(page, selector, 'touchstart', from, 90);
      await emitTouch(page, selector, 'touchmove', (from + to) / 2, 90);
      await emitTouch(page, selector, 'touchmove', to, 90);
      await emitTouch(page, selector, 'touchend', to, 90);
    }
    await nearby.tap();
    await expect(page.locator('.map-page-chrome')).toBeVisible();

    await swipe('.map-page .nearby-map', 300, 85);
    await expect(editor).toBeHidden();
    await expect(nearby).toHaveAttribute('aria-current', 'page');
    await swipe('.map-page-chrome', 300, 85);
    await expect(editor).toBeHidden();
    await expect(manage).toHaveCount(0);
    await dock.getByRole('button', { name: 'Departures', exact: true }).tap();
    await manage.tap();
    await expect(editor).toBeVisible();
    expect(await dock.evaluate((node, original) => node === original, originalDock)).toBe(true);
    expect(await dock.boundingBox()).toEqual(bounds);

    await expect(editor.getByRole('button', { name: 'Morning', exact: true })).toBeVisible();
    await swipe('.viola-editor .page-name-btn', 80, 295);
    await expect(editor).toBeHidden();
    await expect(nearby).toHaveAttribute('aria-current', 'page');
    expect(await dock.evaluate((node, original) => node === original, originalDock)).toBe(true);
    expect(await dock.boundingBox()).toEqual(bounds);
  });

  test('Viola departure cards acknowledge collapse immediately and accept another tap', async ({ page }) => {
    await openMotionApp(page, [pages[0]], true, 'viola');
    const card = page.locator('.page-slot .card-main');
    await card.tap();
    await page.clock.runFor(320);
    await expect(card).toHaveAttribute('aria-expanded', 'true');
    await card.tap();
    await page.clock.runFor(16);
    expect(await card.getAttribute('aria-expanded')).toBe('false');
    await card.tap();
    await page.clock.runFor(320);
    await expect(card).toHaveAttribute('aria-expanded', 'true');
  });

  test('keeps deck position continuous when a touch interrupts settling', async ({ page }) => {
    await openMotionApp(page);
    await page.keyboard.press('ArrowRight');
    await page.clock.fastForward(48);

    const activeCard = '.page-slot:not(.page-slot-preview) .card-main';
    const slot = '.page-slot:not(.page-slot-preview)';
    expect(await readOffset(page, slot)).toBeLessThan(0);
    expect(await readOffset(page, slot)).toBeGreaterThan(-390);

    await emitTouch(page, activeCard, 'touchstart', 200, 300);
    const grabbed = await readOffset(page, slot);
    await page.clock.fastForward(16);
    expect(await readOffset(page, slot)).toBeCloseTo(grabbed, 0);
    await emitTouch(page, activeCard, 'touchmove', 220, 300);
    await page.clock.fastForward(16);
    const after = await readOffset(page, slot);
    expect(Math.abs(after - grabbed - 20)).toBeLessThanOrEqual(1);
  });

  test('reverses a pending keyboard destination without committing it', async ({ page }) => {
    await openMotionApp(page, pages, false);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(32);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Afternoon' })).not.toBeVisible();
    await expect.poll(
      () => readOffset(page, '.page-slot:not(.page-slot-preview)'),
      { timeout: 3_000 },
    ).toBeCloseTo(0, 0);
  });

  test('keeps the last page populated while returning from Nearby', async ({ page }) => {
    const transit = await openMotionApp(page, pages, false);
    for (const title of ['Afternoon', 'Evening']) {
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
    await expect(page.locator('.loading-skeleton')).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { name: 'Nearby', level: 1 })).toBeVisible();

    transit.delayFutureDepartures();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('heading', { name: 'Evening' })).toBeVisible();
    await expect(page.locator('.loading-skeleton')).toHaveCount(0, { timeout: 200 });
  });

  test('does not render a map canvas when Nearby has no usable location', async ({ page }) => {
    const mapRequests: string[] = [];
    page.on('request', (request) => {
      if (/maplibre|tiles|styles/.test(request.url())) mapRequests.push(request.url());
    });
    await openMotionApp(page, [pages[0]]);
    await page.keyboard.press('ArrowRight');
    await page.clock.fastForward(1_000);
    await expect(page.getByRole('heading', { name: 'Nearby', level: 1 })).toBeVisible();
    await expect(page.locator('.nearby-surface canvas')).toHaveCount(0);
    expect(mapRequests).toEqual([]);
  });
});
