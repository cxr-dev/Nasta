import { expect, test } from "@playwright/test";
import { seedSavedCommute, seedCachedSchedule, liveDepartures } from './support/commuteFixture';

async function seedOfflinePage(page: import("@playwright/test").Page): Promise<void> {
  await page.addInitScript(() => {
    const releaseSeen = localStorage.getItem('nasta_release_seen');
    localStorage.clear();
    if (releaseSeen) localStorage.setItem('nasta_release_seen', releaseSeen);
    localStorage.setItem("nasta_settings", JSON.stringify({ language: "en", theme: "light" }));
    localStorage.setItem("nasta_routes", JSON.stringify([{ id: "pwa-page", name: "Offline test", segments: [] }]));
  });
}

async function waitForServiceWorker(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

test.describe("PWA runtime", () => {
  test('preserves selected designs, appearance and the Viola photograph across offline reloads', async ({ page, context }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('nasta_settings')) localStorage.setItem('nasta_settings', JSON.stringify({ theme: 'light', language: 'en' }));
      if (!localStorage.getItem('nasta_routes')) localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'viola-offline', name: 'Arbete', segments: [] }]));
    });
    await context.route('**/*.integration.sl.se/**', route => route.fulfill({ json: { departures: [] } }));
    await page.goto('/Nasta/');
    await expect(page.locator('html')).toHaveAttribute('data-design', 'classic');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await page.getByRole('button', { name: /^Viola / }).click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await waitForServiceWorker(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(async () => {
      try { await fetch('/Nasta/version.json?offline-probe'); return false; } catch { return true; }
    })).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('data-design', 'viola');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('h1.page-title')).toHaveText('Arbete');
    const width = await page.locator('.page-chrome').evaluate(async el => {
      const url = getComputedStyle(el).backgroundImage.match(/url\("?([^"\)]+)"?\)/)?.[1];
      if (!url) return 0;
      const response = await fetch(url);
      const image = await createImageBitmap(await response.blob());
      const width = image.width;
      image.close();
      return width;
    });
    expect(width).toBe(900);
    const dock = page.locator('.primary-dock');
    await expect(dock).toContainText('Departures');
    await dock.getByRole('button', { name: 'Map', exact: true }).tap();
    await expect(page.locator('.nearby-panel').getByRole('searchbox', { name: 'Search stops' })).toBeVisible();
    await dock.getByRole('button', { name: 'Departures', exact: true }).tap();
    await expect(page.locator('h1.page-title')).toHaveText('Arbete');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await page.getByRole('button', { name: /^Classic / }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-design', 'classic');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: 'Arbete', exact: true })).toBeVisible();
    await expect(page.locator('.primary-dock').getByRole('button')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
  });

  test('keeps Explore and Journeys visible after leaving Map with the PWA worker active', async ({ page, context }) => {
    await page.addInitScript(() => {
      localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', language: 'en', theme: 'dark', locationServicesEnabled: false }));
      localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'pwa-page', name: 'My departures', segments: [] }]));
    });
    await context.route('**/basemaps.cartocdn.com/**', route =>
      route.fulfill({ json: { version: 8, sources: {}, layers: [] } }));
    await context.route('**/*.integration.sl.se/**', route => route.fulfill({ json: { departures: [] } }));
    await page.goto('/Nasta/');
    await waitForServiceWorker(page);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    const dock = page.getByRole('navigation', { name: 'Page navigation' });
    await dock.getByRole('button', { name: 'Map', exact: true }).tap();
    await expect(page.locator('.nearby-map.fullscreen')).toBeVisible();
    await dock.getByRole('button', { name: 'Explore', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Beer bars' })).toBeVisible();
    await expect(page.locator('.nearby-viewport')).not.toBeVisible();
    await dock.getByRole('button', { name: 'Journeys', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Find route' })).toBeVisible();
    await expect(page.locator('.nearby-viewport')).not.toBeVisible();
    await dock.getByRole('button', { name: 'Map', exact: true }).tap();
    await expect(page.locator('.nearby-map.fullscreen')).toBeVisible();
  });

  test('shows useful cached departures offline and replaces them with live data on reconnect', async ({ page, context }) => {
    let live = false;
    await context.route('**/*.integration.sl.se/**', async (route) => {
      const departures = route.request().url().includes('/departures');
      await route.fulfill({ json: departures ? live ? liveDepartures() : { departures: [] } : [] });
    });
    await seedSavedCommute(page);
    await page.goto('/Nasta/');
    await waitForServiceWorker(page);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await seedCachedSchedule(page);
    // Chromium offline emulation resets navigator.onLine during SW navigation.
    // Keep the signal explicit while the browser network is actually offline.
    await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
    await context.setOffline(true);
    const offlinePage = await context.newPage();
    await offlinePage.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => offlinePage.evaluate(() => navigator.onLine)).toBe(false);
    expect(await offlinePage.evaluate(async () => {
      try { await fetch('/Nasta/version.json?offline-probe'); return false; } catch { return true; }
    })).toBe(true);
    const card = offlinePage.getByTestId('segment-row');
    await expect(card).toContainText('T-Centralen');
    await expect(card.getByTestId('countdown-minutes')).toBeVisible();
    await expect(card).toContainText('Times may have changed');
    await expect(card.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    live = true;
    await offlinePage.evaluate(() => Reflect.deleteProperty(navigator, 'onLine'));
    await context.setOffline(false);
    await offlinePage.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(card.getByTestId('countdown-minutes')).toContainText('4 min');
    await expect(card).not.toContainText('Times may have changed');
    await expect.poll(() => offlinePage.evaluate(() => JSON.parse(localStorage.getItem('nasta_routes')!)[0].segments.length)).toBe(1);
  });

  test('does not invent an offline departure when no schedule was cached', async ({ page, context }) => {
    await seedSavedCommute(page);
    await context.route('**/*.integration.sl.se/**', (route) => route.fulfill({ json: { departures: [] } }));
    await page.goto('/Nasta/');
    await waitForServiceWorker(page);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    // Chromium offline emulation resets navigator.onLine during SW navigation.
    // Keep the signal explicit while the browser network is actually offline.
    await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
    await context.setOffline(true);
    const offlinePage = await context.newPage();
    await offlinePage.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => offlinePage.evaluate(() => navigator.onLine)).toBe(false);
    expect(await offlinePage.evaluate(async () => {
      try { await fetch('/Nasta/version.json?offline-probe'); return false; } catch { return true; }
    })).toBe(true);
    const card = offlinePage.getByTestId('segment-row');
    await expect(card).toContainText('Departures unavailable');
    await expect(card.getByTestId('countdown-minutes')).toHaveCount(0);
  });
  test("restores an enabled, granted location after reload without the Permissions API", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"], { origin: "http://localhost:4173" });
    await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
    await page.addInitScript(() => {
      const releaseSeen = localStorage.getItem('nasta_release_seen');
      localStorage.clear();
      if (releaseSeen) localStorage.setItem('nasta_release_seen', releaseSeen);
      localStorage.setItem("nasta_settings", JSON.stringify({ language: "en", theme: "light", locationServicesEnabled: true }));
      localStorage.setItem("nasta_routes", JSON.stringify([{
        id: "location-page",
        name: "Location test",
        segments: [{
          id: "location-segment",
          line: "14",
          lineName: "14",
          direction: { code: 1, destination: "Mörby centrum", stopPointId: "" },
          fromStop: { id: "from", name: "T-Centralen", siteId: "100" },
          toStop: { id: "to", name: "Mörby centrum", siteId: "456" },
          transportType: "metro",
        }],
      }]));
      Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
      let calls = 0;
      const getCurrentPosition = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        configurable: true,
        value: (...args: Parameters<Geolocation["getCurrentPosition"]>) => {
          calls += 1;
          (window as Window & { __nastaGeolocationCalls?: number }).__nastaGeolocationCalls = calls;
          return getCurrentPosition(...args);
        },
      });
    });
    await page.goto("/Nasta/", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Location test" })).toBeVisible();
    await waitForServiceWorker(page);

    await page.reload({ waitUntil: "load" });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await page.keyboard.press("ArrowRight");

    const surface = page.locator(".nearby-surface");
    await expect(surface).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as Window & { __nastaGeolocationCalls?: number }).__nastaGeolocationCalls ?? 0)).toBeGreaterThan(0);
    await expect(surface.locator(".location-prompt")).toHaveCount(0);
  });

  test("keeps a previously loaded shell usable after an offline reload", async ({ page, context }) => {
    await seedOfflinePage(page);
    await page.goto("/Nasta/", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Offline test" })).toBeVisible();
    await waitForServiceWorker(page);

    await page.reload({ waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Offline test" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Offline test" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Add/ })).toBeVisible();
  });

  test("announces and dismisses an available update", async ({ page }) => {
    await seedOfflinePage(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/Nasta/", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Offline test" })).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("pwa-update-available")));
    const banner = page.getByRole("status").filter({ hasText: "Update ready" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toBeHidden();
  });
});
