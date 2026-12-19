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
    await expect(journeys.getByRole('button', { name: 'Search journey' })).toBeVisible();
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
