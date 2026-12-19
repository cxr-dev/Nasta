import { expect, test } from "./support/mobileTest";
import { type Locator, type Page } from "@playwright/test";
import { CommuterApp } from './support/commuterApp';

type MarkerGeometry = {
  label: string;
  instance: string | null;
  position: string;
  transform: string;
  x: number;
  y: number;
};

async function readMarkerGeometry(markers: Locator): Promise<MarkerGeometry[]> {
  return markers.evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      label: element.getAttribute('aria-label') ?? '',
      instance: element.getAttribute('data-marker-instance'),
      position: style.position,
      transform: style.transform,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }).sort((a, b) => a.label.localeCompare(b.label)));
}

function markerDistances(markers: MarkerGeometry[]): number[] {
  const distances: number[] = [];
  for (let first = 0; first < markers.length; first += 1) {
    for (let second = first + 1; second < markers.length; second += 1) {
      distances.push(Math.hypot(
        markers[second].x - markers[first].x,
        markers[second].y - markers[first].y,
      ));
    }
  }
  return distances;
}

function expectCoherentScale(before: MarkerGeometry[], after: MarkerGeometry[], expectedScale?: number): number {
  const beforeDistances = markerDistances(before);
  const afterDistances = markerDistances(after);
  const ratios = beforeDistances.map((distance, index) => afterDistances[index] / distance);
  const scale = ratios[0];
  for (const ratio of ratios) expect(ratio).toBeCloseTo(expectedScale ?? scale, 1);
  return scale;
}

async function waitForMarkersToSettle(markers: Locator): Promise<void> {
  let previous = '';
  await expect.poll(async () => {
    const current = JSON.stringify((await readMarkerGeometry(markers)).map(({ x, y }) => [x, y]));
    const settled = current === previous;
    previous = current;
    return settled;
  }, { timeout: 5_000, intervals: [100, 150, 250] }).toBe(true);
}

async function removePermissionsApi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: undefined });
  });
}

async function mockNearbyStops(page: Page, sites = [{ id: 100, name: 'T-Centralen', lat: 59.33, lon: 18.06 }]): Promise<void> {
  await page.route('**/v1/sites', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(sites),
  }));
}

test('does not prompt for location on cold activation until the user asks', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'prompt' }) } });
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      configurable: true,
      value: (success: PositionCallback) => setTimeout(() => {
        success({ coords: { latitude: 59.33, longitude: 18.06, accuracy: 20 } } as GeolocationPosition);
      }, 250),
    });
  });
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await mockNearbyStops(page);
  await app.open();
  await page.evaluate(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'light', locationServicesEnabled: true }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const surface = page.locator('.nearby-surface');
  await expect(surface.locator('.location-prompt')).toContainText(/Allow location|Tillåt plats/i);
  await expect(surface.locator('.map-location-status')).toHaveCount(0);
  await expect(surface.getByRole('button', { name: /Retry|Försök igen/i })).toHaveCount(0);
  await surface.getByRole('button', { name: /Allow location|Tillåt plats/i }).click();
  await expect(surface.locator('.station-card').filter({ hasText: 'T-Centralen' })).toBeVisible({ timeout: 15_000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.nearby-surface').getByRole('button', { name: /Allow location|Tillåt plats/i })).toHaveCount(0);
  await expect(page.locator('.nearby-surface').locator('.station-card').filter({ hasText: 'T-Centralen' })).toBeVisible({ timeout: 15_000 });
});

test('restores an enabled, granted location after reload without the Permissions API', async ({ page, context, baseURL }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await mockNearbyStops(page);
  await context.grantPermissions(['geolocation'], { origin: new URL(baseURL!).origin });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await removePermissionsApi(page);
  await app.open();

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('switch', { name: /Location services|Platsjänster/i }).click();
  await page.getByRole('button', { name: /Close settings|Stäng inställningar/i }).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const surface = page.locator('.nearby-surface');
  await expect(surface).toBeVisible();
  await expect(surface.locator('.map-location-status')).toHaveCount(0);
  await expect(surface.getByRole('button', { name: /Enable location|Retry|Aktivera plats|Försök igen/i })).toHaveCount(0);
  await expect(surface.locator('.station-card').filter({ hasText: 'T-Centralen' })).toBeVisible({ timeout: 15_000 });
});

test.describe('Viola location and touch controls', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('remembers Settings consent through menu navigation and reload without the Permissions API', async ({ page }) => {
    await page.route('**/basemaps.cartocdn.com/**', route => route.fulfill({ json: {
      version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f5e9d8' } }],
    } }));
    await removePermissionsApi(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
        configurable: true,
        value: (success: PositionCallback) => {
          sessionStorage.setItem('location-calls', String(Number(sessionStorage.getItem('location-calls')) + 1));
          setTimeout(() => success({ coords: { latitude: 59.33, longitude: 18.06, accuracy: 20 } } as GeolocationPosition), 250);
        },
      });
    });
    const app = new CommuterApp(page);
    await app.mockDepartures();
    await mockNearbyStops(page);
    await app.open();
    await page.evaluate(() => localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', design: 'viola', theme: 'light' })));
    await page.reload();

    await page.getByRole('button', { name: 'Settings', exact: true }).tap();
    await page.getByRole('switch', { name: /Location services/i }).tap();
    await page.getByRole('button', { name: 'Close settings', exact: true }).tap();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('nasta_location_access_accepted'))).toBe('true');

    for (let visit = 0; visit < 2; visit += 1) {
      if (visit) await page.reload();
      const dock = page.locator('.primary-dock');
      await dock.getByRole('button', { name: 'Map', exact: true }).tap();
      const surface = page.locator('.nearby-surface');
      await expect(surface.getByRole('button', { name: /Allow location|Enable location/i })).toHaveCount(0);
      await expect(surface.locator('.map-wrap.map-page .nearby-stop-marker[aria-label="T-Centralen"]')).toBeVisible();
      await expect(surface.locator('.location-prompt')).toHaveCount(0);
      await dock.getByRole('button', { name: 'Departures', exact: true }).tap();
      await page.locator('.page-slot .card-main').tap();
      await expect(page.locator('.page-slot .card-main')).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('button', { name: 'Manage pages', exact: true }).tap();
      await expect(page.getByRole('region', { name: 'Manage pages', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close editor', exact: true }).tap();
      await expect(page.getByRole('region', { name: 'Manage pages', exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('location-calls'))).toBe(String(visit + 1));
    }
  });

  for (const access of ['prompt', 'granted', 'denied'] as const) {
    test(`keeps menu controls responsive without automatically retrying ${access} location`, async ({ page }) => {
      await page.addInitScript((access) => {
        Object.defineProperty(navigator, 'permissions', {
          configurable: true,
          value: { query: async () => {
            sessionStorage.setItem('permission-checks', String(Number(sessionStorage.getItem('permission-checks')) + 1));
            return { state: access };
          } },
        });
        Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
          configurable: true,
          value: (_success: PositionCallback, failure: PositionErrorCallback) => {
            sessionStorage.setItem('location-calls', String(Number(sessionStorage.getItem('location-calls')) + 1));
            setTimeout(() => failure({ code: 3 } as GeolocationPositionError), 50);
          },
        });
      }, access);
      const app = new CommuterApp(page);
      await app.mockDepartures();
      await mockNearbyStops(page);
      await app.open();
      await page.evaluate(() => localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', design: 'viola', theme: 'light', locationServicesEnabled: true })));
      await page.reload();

      const dock = page.locator('.primary-dock');
      for (let visit = 0; visit < 3; visit += 1) {
        await dock.getByRole('button', { name: 'Map', exact: true }).tap();
        await expect(page.locator('.map-page-chrome button[aria-label]')).toBeVisible();
        await dock.getByRole('button', { name: 'Departures', exact: true }).tap();
        await expect(dock.getByRole('button', { name: 'Departures', exact: true })).toHaveAttribute('aria-current', 'page');
      }
      await page.getByRole('button', { name: 'Manage pages', exact: true }).tap();
      await expect(page.getByRole('region', { name: 'Manage pages', exact: true })).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem('permission-checks'))).toBe('1');
      expect(await page.evaluate(() => Number(sessionStorage.getItem('location-calls')))).toBe(access === 'granted' ? 1 : 0);
    });
  }
});

test('keeps user and stop markers locked to one geographic frame', async ({ page, context }, testInfo) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await mockNearbyStops(page, [
    { id: 101, name: 'North stop', lat: 59.331, lon: 18.059 },
    { id: 102, name: 'East stop', lat: 59.33, lon: 18.062 },
    { id: 103, name: 'South stop', lat: 59.329, lon: 18.06 },
  ]);
  await page.route('https://basemaps.cartocdn.com/gl/**/style.json', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#111' } }] }),
  }));
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.evaluate(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'dark', locationServicesEnabled: true }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const surface = page.locator('.nearby-surface');
  const markers = surface.locator('.nearby-stop-marker');
  const markerRoots = surface.locator('.nearby-stop-marker, .nearby-user-marker');
  const dots = surface.locator('.nearby-stop-marker-dot');
  await expect(surface.locator('.station-card')).toHaveCount(3, { timeout: 15_000 });
  await expect(markers).toHaveCount(3, { timeout: 15_000 });
  await expect(dots).toHaveCount(3);
  await expect(surface.locator('.nearby-stop-marker[aria-label="North stop"]')).toBeVisible();
  await expect(surface.locator('.nearby-stop-marker[aria-label="East stop"]')).toBeVisible();
  await expect(surface.locator('.nearby-stop-marker[aria-label="South stop"]')).toBeVisible();
  for (let index = 0; index < 3; index += 1) {
    const dot = dots.nth(index);
    await expect(dot).toBeVisible();
    await expect(dot).toHaveCSS('width', '25px');
    await expect(dot).toHaveCSS('height', '25px');
    expect(await dot.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  }

  await expect(markerRoots).toHaveCount(4);
  await markerRoots.evaluateAll((elements) => {
    elements.forEach((element, index) => element.setAttribute('data-marker-instance', `marker-${index}`));
  });
  const embedded = await readMarkerGeometry(markerRoots);
  for (const marker of embedded) {
    expect(marker.position).toBe('absolute');
    expect(marker.transform).not.toBe('none');
  }

  await surface.getByRole('button', { name: /expand map fullscreen/i }).click();
  const dialog = page.getByRole('dialog', { name: /map/i });
  await expect(dialog).toBeVisible();
  const fullscreenMarkers = dialog.locator('.nearby-stop-marker, .nearby-user-marker');
  await waitForMarkersToSettle(fullscreenMarkers);
  const fullscreen = await readMarkerGeometry(fullscreenMarkers);
  expect(fullscreen.map(({ label, instance }) => ({ label, instance })))
    .toEqual(embedded.map(({ label, instance }) => ({ label, instance })));
  expectCoherentScale(embedded, fullscreen, 1);

  const fullscreenBounds = await dialog.boundingBox();
  await page.mouse.move(
    fullscreenBounds!.x + fullscreenBounds!.width * 0.8,
    fullscreenBounds!.y + fullscreenBounds!.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    fullscreenBounds!.x + fullscreenBounds!.width * 0.8 + 70,
    fullscreenBounds!.y + fullscreenBounds!.height * 0.5 + 40,
    { steps: 8 },
  );
  await page.mouse.up();
  await waitForMarkersToSettle(fullscreenMarkers);
  const panned = await readMarkerGeometry(fullscreenMarkers);
  const panDelta = { x: panned[0].x - fullscreen[0].x, y: panned[0].y - fullscreen[0].y };
  expect(Math.hypot(panDelta.x, panDelta.y)).toBeGreaterThan(20);
  for (let index = 1; index < panned.length; index += 1) {
    // MapLibre projects and rounds each marker independently to a CSS pixel.
    expect(Math.abs(panned[index].x - fullscreen[index].x - panDelta.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(panned[index].y - fullscreen[index].y - panDelta.y)).toBeLessThanOrEqual(1);
  }
  expectCoherentScale(fullscreen, panned, 1);

  let finalFullscreen = panned;
  if (testInfo.project.name === 'chromium') {
    await page.mouse.move(
      fullscreenBounds!.x + fullscreenBounds!.width / 2,
      fullscreenBounds!.y + fullscreenBounds!.height / 2,
    );
    await page.mouse.wheel(0, -500);
    await waitForMarkersToSettle(fullscreenMarkers);
    finalFullscreen = await readMarkerGeometry(fullscreenMarkers);
    expect(expectCoherentScale(panned, finalFullscreen)).toBeGreaterThan(1.1);
  }

  await dialog.getByRole('button', { name: /minimize map/i }).click();
  await expect(dialog).toHaveCount(0);
  await waitForMarkersToSettle(markerRoots);
  const restored = await readMarkerGeometry(markerRoots);
  expect(restored.map(({ label, instance }) => ({ label, instance })))
    .toEqual(embedded.map(({ label, instance }) => ({ label, instance })));
  expectCoherentScale(finalFullscreen, restored, 1);

  const embeddedBounds = await surface.locator('.map-wrap').boundingBox();
  await page.mouse.move(embeddedBounds!.x + 30, embeddedBounds!.y + embeddedBounds!.height / 2);
  await page.mouse.down();
  await page.mouse.move(embeddedBounds!.x + 80, embeddedBounds!.y + embeddedBounds!.height / 2, { steps: 5 });
  await page.mouse.up();
  const afterEmbeddedDrag = await readMarkerGeometry(markerRoots);
  for (let index = 0; index < restored.length; index += 1) {
    expect(afterEmbeddedDrag[index].x).toBeCloseTo(restored[index].x, 0);
    expect(afterEmbeddedDrag[index].y).toBeCloseTo(restored[index].y, 0);
  }
});

test('keeps two nearby departure previews contained at mobile width', async ({ page, context }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await page.route('**/sites/*/departures**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ departures: [
      {
        line: { designation: '14' },
        direction_code: 1,
        destination: 'Mörby centrum',
        display: '5 min',
        expected: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
      {
        line: { designation: '1' },
        direction_code: 1,
        destination: 'Frihamnen',
        display: '12 min',
        expected: new Date(Date.now() + 12 * 60_000).toISOString(),
      },
    ] }),
  }));
  await mockNearbyStops(page);
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.evaluate(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'dark', locationServicesEnabled: true }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const card = page.locator('.station-card').filter({ hasText: 'T-Centralen' });
  const preview = card.locator('.station-preview');
  const rows = preview.locator('.departure-preview');
  await expect(rows).toHaveCount(2, { timeout: 15_000 });
  const bounds = await rows.evaluateAll((elements, previewElement) => ({
    preview: (previewElement as Element).getBoundingClientRect().toJSON(),
    rows: elements.map((element) => ({
      box: element.getBoundingClientRect().toJSON(),
      content: Array.from(element.children, (child) => child.getBoundingClientRect().toJSON()),
    })),
  }), await preview.elementHandle());

  expect(bounds.rows[0].box.bottom).toBeLessThanOrEqual(bounds.rows[1].box.top + 0.5);
  expect(bounds.rows[0].box.top).toBeGreaterThanOrEqual(bounds.preview.top - 0.5);
  expect(bounds.rows[1].box.bottom).toBeLessThanOrEqual(bounds.preview.bottom + 0.5);
  for (const row of bounds.rows) {
    expect(Math.min(...row.content.map((item) => item.top))).toBeGreaterThanOrEqual(row.box.top - 0.5);
    expect(Math.max(...row.content.map((item) => item.bottom))).toBeLessThanOrEqual(row.box.bottom + 0.5);
  }
});

test('keeps Nearby usable when the MapLibre module fails to load', async ({ page, context }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await mockNearbyStops(page);
  await page.route('**/assets/*maplibre*', (route) => route.abort());
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.evaluate(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'light', locationServicesEnabled: true }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const surface = page.locator('.nearby-surface');
  await expect(surface.locator('.station-card').filter({ hasText: 'T-Centralen' })).toBeVisible({ timeout: 15_000 });
  await expect(surface.locator('.map-fallback')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0);
  await surface.locator('.station-card').filter({ hasText: 'T-Centralen' }).click();
  await expect(surface.getByRole('heading', { name: 'T-Centralen' })).toBeVisible();
});

test('moves focus safely from a nearby station into its departure board', async ({ page }) => {
  const ariaWarnings: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Blocked aria-hidden')) ariaWarnings.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const app = new CommuterApp(page);
  await app.mockDepartures();
  await page.route('**/journeyplanner.integration.sl.se/v2/stop-finder**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ locations: [{
      id: '9091001000100',
      name: 'T-Centralen',
      disassembledName: 'T-Centralen',
      coord: [59.33, 18.06],
      type: 'stop',
      productClasses: [1],
    }] }),
  }));
  await app.open();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await page.keyboard.press('ArrowRight');
  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('textbox', { name: /search stops/i }).fill('Central');
  const station = nearby.locator('.station-card').filter({ hasText: 'T-Centralen' });
  await station.click();

  await expect(nearby.getByRole('heading', { name: 'T-Centralen' })).toBeVisible();
  const back = nearby.getByRole('button', { name: /^Back$/i });
  await expect(back).toBeFocused();
  await back.click();
  await expect(nearby.getByRole('heading', { name: 'Nearby', level: 1 })).toBeVisible();
  await expect(station).toBeFocused();
  expect(ariaWarnings).toEqual([]);
  expect(pageErrors).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0);
});

test('keeps a nearby stop board open after a resource-style error', async ({ page }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await page.route('**/journeyplanner.integration.sl.se/v2/stop-finder**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ locations: [{
      id: '9091001000100',
      name: 'T-Centralen',
      disassembledName: 'T-Centralen',
      coord: [59.33, 18.06],
      type: 'stop',
      productClasses: [1],
    }] }),
  }));
  await app.open();

  await page.keyboard.press('ArrowRight');
  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('textbox', { name: /search stops/i }).fill('Central');
  await nearby.locator('.station-card').filter({ hasText: 'T-Centralen' }).click();
  await expect(nearby.getByRole('heading', { name: 'T-Centralen' })).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event('error')));

  await expect(nearby.getByRole('heading', { name: 'T-Centralen' })).toBeVisible();
  await expect(nearby.locator('.board-panel .departure-list').getByText('Mörby centrum')).toBeVisible();
});

test('ranks a nearby Rökubbsgatan ahead of distant Röksta despite SL relevance', async ({ page, context }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await page.route('**/journeyplanner.integration.sl.se/v2/stop-finder**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ locations: [
      {
        id: '9091001000101',
        name: 'Röksta',
        disassembledName: 'Röksta',
        coord: [59.9, 18.06],
        type: 'stop',
        productClasses: [1],
        matchQuality: 990,
      },
      {
        id: '9091001000102',
        name: 'Rökubbsgatan',
        disassembledName: 'Rökubbsgatan',
        coord: [59.331, 18.061],
        type: 'stop',
        productClasses: [1],
        matchQuality: 100,
      },
    ] }),
  }));
  await mockNearbyStops(page);
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.evaluate(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'light', locationServicesEnabled: true }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.keyboard.press('ArrowRight');

  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('textbox', { name: /search stops/i }).fill('rök');
  const cards = nearby.locator('.station-card');
  await expect(cards).toHaveCount(2, { timeout: 15_000 });
  await expect(cards).toHaveText([/Rökubbsgatan/, /Röksta/]);
});

test('opens the Nearby map fullscreen with a history-backed close action', async ({ page, context }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.keyboard.press('ArrowRight');

  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('button', { name: /enable location/i }).click();
  await expect(nearby.locator('.map-wrap')).toBeVisible({ timeout: 15_000 });
  const expand = nearby.getByRole('button', { name: /expand map fullscreen/i });
  const historyBefore = await page.evaluate(() => history.length);
  await expand.click();

  const dialog = page.getByRole('dialog', { name: /map/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.nearby-map')).toHaveCSS('touch-action', 'none');
  await expect(dialog.locator('.drawer-scroll')).toHaveCSS('touch-action', 'pan-y');
  expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1);
  await dialog.getByRole('button', { name: /minimize map/i }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => history.state?.nastaFullscreenView ?? null)).toBeNull();
});

test('keeps the Nearby expand control at the preview edge with a standalone safe area', async ({ page, context }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:4173' });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await app.open();
  await page.keyboard.press('ArrowRight');

  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('button', { name: /enable location/i }).click();
  await expect(nearby.locator('.map-wrap')).toBeVisible({ timeout: 15_000 });
  const map = nearby.locator('.map-wrap');
  const expand = nearby.getByRole('button', { name: /expand map fullscreen/i });
  await map.evaluate((element) => element.style.setProperty('--map-control-safe-top', '47px'));

  const embeddedMap = await map.boundingBox();
  const embeddedExpand = await expand.boundingBox();
  expect(embeddedExpand!.y - embeddedMap!.y).toBeCloseTo(12, 0);

  await expand.click();
  const close = page.getByRole('dialog', { name: /map/i }).getByRole('button', { name: /minimize map/i });
  await expect(close).toBeVisible();
  expect((await close.boundingBox())!.y).toBeCloseTo(59, 0);
});

test('shows a 12-hour fallback together with a stop disruption', async ({ page }) => {
  const app = new CommuterApp(page);
  await app.mockDepartures();
  await page.route('**/journeyplanner.integration.sl.se/v2/stop-finder**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ locations: [{
      id: '9091001000100',
      name: 'T-Centralen',
      disassembledName: 'T-Centralen',
      coord: [59.33, 18.06],
      type: 'stop',
      productClasses: [1],
    }] }),
  }));
  await page.route('**/transport.integration.sl.se/v1/sites/*/departures**', async (route) => {
    const forecast = new URL(route.request().url()).searchParams.get('forecast');
    const body = forecast === '720'
      ? {
          departures: [{
            line: { designation: '14' },
            direction_code: 1,
            destination: 'Mörby centrum',
            expected: new Date(Date.now() + 7 * 60 * 60_000).toISOString(),
          }],
        }
      : {
          departures: [],
          stop_deviations: [{ site_id: '100', message: 'Platform temporarily moved' }],
        };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/basemaps.cartocdn.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
  }));
  await app.open();
  await page.keyboard.press('ArrowRight');

  const nearby = page.locator('.nearby-surface');
  await nearby.getByRole('textbox', { name: /search stops/i }).fill('Central');
  await nearby.locator('.station-card').filter({ hasText: 'T-Centralen' }).click();
  await expect(nearby.getByRole('heading', { name: 'T-Centralen' })).toBeVisible();
  await expect(nearby.getByText(/Next service/i)).toBeVisible();
  await expect(nearby.getByText('Platform temporarily moved')).toBeVisible();
  await expect(nearby.getByText('Mörby centrum')).toBeVisible();
});
