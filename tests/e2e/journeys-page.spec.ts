import { test, expect } from './support/mobileTest';

for (const design of ['classic', 'viola'] as const) {
  test(`starts and resumes an explicit journey in ${design}`, { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
    const now = Date.now();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*.integration.sl.se/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/stop-finder')) return route.fulfill({ json: { locations: [] } });
      if (url.pathname.endsWith('/trips')) return route.fulfill({ json: { journeys: [] } });
      if (url.pathname.includes('/departures')) return route.fulfill({ json: { departures: [] } });
      return route.fulfill({ json: [] });
    });
    await page.route('https://izrgqxgsuhogrukisfrd.supabase.co/**', route => route.fulfill({ json: [] }));

    await page.addInitScript(({ design, now }) => {
      if (localStorage.getItem('nasta_routes')) return;
      localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'dark', design, locationServicesEnabled: false }));
      const departureTime = now + 15 * 60_000;
      const arrivalTime = now + 28 * 60_000;
      const leg = { originName: 'Gärdet', destName: 'Slussen', transportType: 'metro',
        line: '13', lineName: '13', directionCode: 1, directionName: 'Norsborg',
        departureTime, arrivalTime, durationMin: 13, platformPosition: 'back' };
      const segment = { id: 'to-slussen', fromStop: { id: 'sl:9221', siteId: '9221', name: 'Gärdet' },
        toStop: { id: 'sl:9192', siteId: '9192', name: 'Slussen' }, line: '13', lineName: '13',
        direction: { code: 1, destination: 'Slussen', stopPointId: '' }, transportType: 'metro',
        journeyMeta: { journeyId: 'slussen-1', originLabel: 'Gärdet', destLabel: 'Slussen',
          legs: [leg], totalDurationMin: 13, transfers: 0, departureTime, arrivalTime,
          query: { origin: 'Gärdet', destination: 'Slussen' }, status: 'planned', updatedAt: now } };
      localStorage.setItem('nasta_routes', JSON.stringify([
        { id: 'home', name: 'Home', segments: [] },
        { id: 'work', name: 'Work', segments: [segment] },
      ]));
    }, { design, now });

    await page.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    const nav = page.getByRole('navigation', { name: 'Page navigation' });
    await nav.getByRole('button', { name: 'Journeys', exact: true }).click();
    const journeys = page.getByTestId('journeys-page');
    await expect(journeys.getByRole('button', { name: 'Find route' })).toBeVisible();
    await journeys.getByRole('button', { name: /Gärdet → Slussen.*Work/ }).click();
    await journeys.getByRole('button', { name: 'Start journey' }).click();
    await expect(journeys.getByRole('heading', { name: 'Go to Gärdet' })).toBeVisible();
    await journeys.getByRole('button', { name: 'I’m at the stop' }).click();
    await expect(journeys.getByRole('heading', { name: 'Board at Gärdet' })).toBeVisible();
    await expect(journeys.getByText('Stand at the back', { exact: false })).toHaveCount(0);
    await expect(journeys.locator('.train-pos, .platform-advice')).toHaveCount(0);
    await journeys.getByRole('button', { name: 'I’m on board' }).click();
    await expect(journeys.getByRole('heading', { name: 'Get off at Slussen' })).toBeVisible();

    await journeys.getByText('Full journey', { exact: true }).click();
    await expect(journeys.getByTestId('journey-route-overview')).toBeVisible();
    await nav.getByRole('button', { name: 'Departures', exact: true }).click();
    await page.getByRole('button', { name: 'Continue to Slussen', exact: false }).click();
    await expect(journeys.getByRole('heading', { name: 'Get off at Slussen' })).toBeVisible();
    await expect(journeys.getByRole('button', { name: 'I’m off the vehicle' })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('plans from my location to a typed station and explains the transfer', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  const now = Date.now();
  const time = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const transit = (line: string, from: string, to: string, departure: number, arrival: number) => ({
    duration: (arrival - departure) * 60,
    transportation: { name: `Metro ${line}`, disassembledName: line, product: { name: 'METRO', class: 2 } },
    origin: { name: from, departureTimePlanned: time(departure) },
    destination: { name: to, arrivalTimePlanned: time(arrival) },
  });
  const expectedParams: Array<string | null> = [];
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'dark', design: 'viola', locationServicesEnabled: false }));
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'planner', name: 'Home', segments: [] }]));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition: (resolve: (position: { coords: {latitude: number; longitude: number; accuracy: number} }) => void) =>
        resolve({ coords: { latitude: 59.345, longitude: 18.095, accuracy: 10 } }),
    } });
  });
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({ json: [] }));
  await page.route('**/*.integration.sl.se/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/stop-finder')) {
      const term = url.searchParams.get('name_sf');
      return route.fulfill({ json: { locations: term === 'Odenplan' ? [{ id: '9091001000009117', name: term, disassembledName: term, type: 'stop' }] : [] } });
    }
    if (!url.pathname.endsWith('/trips')) return route.fulfill({ json: [] });
    expectedParams.push(url.searchParams.get('name_origin'));
    return route.fulfill({ json: { journeys: url.searchParams.get('max_changes') === '0' ? [] : [{ legs: [
      { type: 'walk', duration: 180, transportation: { product: { class: 100 } },
        origin: { name: 'Start', departureTimePlanned: time(2) }, destination: { name: 'Gärdet', arrivalTimePlanned: time(5) } },
      transit('13', 'Gärdet', 'T-Centralen', 5, 11),
      { duration: 180, transportation: { product: { class: 99 } },
        origin: { name: 'T-Centralen', departureTimePlanned: time(11) }, destination: { name: 'T-Centralen', arrivalTimePlanned: time(14) } },
      transit('17', 'T-Centralen', 'Odenplan', 14, 18),
    ] }] } });
  });

  await page.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Journeys' }).click();
  const planner = page.getByTestId('journeys-page');
  const from = planner.getByRole('textbox', { name: /^from$/i });
  await expect(from).toHaveValue('');
  await planner.getByRole('button', { name: 'Use my location' }).click();
  await expect(from).toHaveValue('My location');
  await planner.getByRole('textbox', { name: /^to$/i }).fill('Odenplan');
  await planner.getByRole('button', { name: 'Find route' }).click();
  const result = planner.locator('.result-card').first();
  await expect(result).toContainText('T-Centralen');
  await result.click();
  await expect(planner.getByTestId('journey-route-overview')).toBeVisible();
  await expect(planner.getByText('No verified carriage advice for this journey.')).toBeVisible();
  expect(expectedParams.length).toBeGreaterThan(0);
  expect(expectedParams.every(value => value === '18.095:59.345:WGS84[dd.ddddd]')).toBe(true);
  await planner.getByRole('button', { name: 'Save journey' }).click();
  await expect(planner.getByRole('button', { name: 'Journey saved' })).toBeDisabled();
  await expect(planner.getByRole('button', { name: /My location → Odenplan/ })).toBeVisible();
});

test('offers the Slussen pilot only as an explicit exit selection', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  const now = Date.parse("2026-12-19T13:00:00Z");
  await page.clock.setFixedTime(now);
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', theme: 'dark', design: 'classic' }));
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'planner', name: 'Home', segments: [] }]));
  });
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({ json: [] }));
  await page.route('**/*.integration.sl.se/**', route => {
    const url = new URL(route.request().url());
    const from = { name: 'Gamla stan', id: '9025001000002022', type: 'platform', departureTimePlanned: new Date(now + 420_000).toISOString() };
    const arrival = { name: 'Slussen', id: '9025001000002012', type: 'platform', parent: { id: '9021001001011000' }, arrivalTimePlanned: new Date(now + 540_000).toISOString() };
    if (url.pathname.endsWith('/stop-finder')) {
      const term = url.searchParams.get('name_sf');
      return route.fulfill({ json: { locations: [{ id: term === 'Gamla stan' ? '1' : '2', name: term, disassembledName: term, type: 'stop' }] } });
    }
    if (!url.pathname.endsWith('/trips')) return route.fulfill({ json: [] });
    return route.fulfill({ json: { journeys: [{ legs: [{
      duration: 120, transportation: { name: 'Metro 13', disassembledName: '13', product: { name: 'METRO', class: 2 },
        destination: { id: '18002781', name: 'Norsborg' } },
      origin: from, destination: arrival, stopSequence: [from, arrival],
    }] }] } });
  });

  await page.goto('/Nasta/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Journeys' }).click();
  const planner = page.getByTestId('journeys-page');
  await planner.getByRole('textbox', { name: /^from$/i }).fill('Gamla stan');
  await planner.getByRole('textbox', { name: /^to$/i }).fill('Slussen');
  await planner.getByRole('button', { name: 'Find route' }).click();
  await planner.locator('.result-card').first().click();
  await expect(planner.getByText('Board at the front')).toHaveCount(0);
  await planner.getByText('Which exit at Slussen?', { exact: true }).click();
  await planner.getByRole('button', { name: 'Götgatan/Hökens gata' }).click();
  await expect(planner.getByRole('region', { name: 'Board at the front' })).toBeVisible();
  await expect(planner.getByRole('link', { name: 'Carriage advice source' })).toBeVisible();
});
