import { expect, test } from './support/mobileTest';

test('@mobile-core @mobile-smoke keeps Nearby ready across fast round trips', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 59.3305, longitude: 18.0427 });
  await page.route('**/basemaps.cartocdn.com/**', (route) => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eee' } }] },
  }));
  await page.route('**/*.integration.sl.se/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.includes('departures') ? {
      departures: [6, 9].map((minutes) => ({
        line: { designation: '10', transport_mode: 'METRO' }, direction_code: 1,
        destination: 'Kungsträdgården', display: `${minutes} min`,
        expected: new Date(Date.now() + minutes * 60_000).toISOString(),
      })),
    } : path.endsWith('/sites') ? [
      { id: 100, name: 'Rådhuset', lat: 59.3305, lon: 18.0427, transport_modes: ['METRO'] },
      { id: 200, name: 'T-Centralen', lat: 59.331, lon: 18.058, transport_modes: ['METRO'] },
    ] : [] });
  });
  await page.route('**/izrgqxgsuhogrukisfrd.supabase.co/**', (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'light', language: 'en', locationServicesEnabled: true }));
    localStorage.setItem('nasta_routes', JSON.stringify([{
      id: 'nearby-performance', name: 'Work', segments: [{
        id: 'nearby-performance-segment', line: '10', lineName: '10', transportType: 'metro',
        direction: { code: 1, destination: 'Kungsträdgården', stopPointId: '' },
        fromStop: { id: 'sl:100', siteId: '100', name: 'Rådhuset', coord: [59.3305, 18.0427] },
        toStop: { id: 'sl:200', siteId: '200', name: 'Kungsträdgården' },
      }],
    }]));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/Nasta/');
  const home = page.locator('.home-nearby');
  await expect(home.locator('.nearby-map')).toHaveAttribute('aria-busy', 'false');
  await expect(home.locator('.home-nearby-ticket')).toBeVisible();
  const homeCanvas = await home.locator('canvas').elementHandle();
  await page.clock.install();

  // Nearby and its map must mount while the outgoing screen is still moving.
  await page.locator('.primary-dock button').nth(1).click();
  await page.clock.runFor(32);
  await expect(page.locator('.nearby-viewport')).toHaveClass(/deck-moving/);
  const nearby = page.locator('.nearby-panel');
  await expect(nearby).toBeAttached();
  await expect(nearby.locator('canvas')).toBeAttached();
  await page.clock.runFor(200);
  await expect(page.locator('.deck-moving')).toHaveCount(0);
  await expect(nearby).not.toHaveAttribute('aria-hidden', 'true');
  await expect(nearby.locator('.station-card').first()).toBeVisible();
  const nearbyCanvas = await nearby.locator('canvas').elementHandle();

  await page.locator('.primary-dock button').first().click();
  await page.clock.runFor(200);
  await expect(page.locator('.deck-moving')).toHaveCount(0);
  await expect(nearby).toHaveAttribute('aria-hidden', 'true');
  await expect(home.locator('.home-nearby-ticket')).toBeVisible();
  expect(await home.locator('canvas').evaluate((element, retained) => element === retained, homeCanvas)).toBe(true);
  await expect(page.locator('.nearby-surface')).toHaveJSProperty('inert', true);

  await page.locator('.primary-dock button').nth(1).click();
  await page.clock.runFor(200);
  await expect(page.locator('.deck-moving')).toHaveCount(0);
  await expect(nearby.locator('.station-card').first()).toBeVisible();
  expect(await nearby.locator('canvas').evaluate((element, retained) => element === retained, nearbyCanvas)).toBe(true);

  // Fresh transit requests must still work after ownership returns to Nearby.
  const searchRequest = page.waitForRequest((request) => request.url().includes('name_sf=Central'));
  await nearby.getByRole('textbox', { name: 'Search stops' }).fill('Central');
  await page.clock.runFor(250);
  await searchRequest;
  await expect(nearby.locator('.station-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});
