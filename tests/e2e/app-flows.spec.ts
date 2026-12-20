import { test, expect } from './support/mobileTest';

for (const design of ['viola', 'classic']) {
  test(`four destinations, one page editor and a location-free map hand-off in ${design}`, { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
    await page.addInitScript(design => {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { configurable: true, value: () => { sessionStorage.setItem('unexpectedGeo', '1'); } });
      localStorage.setItem('nasta_settings', JSON.stringify({ design, language: 'en', theme: 'dark', locationServicesEnabled: false, afterworkVenuesEnabled: false }));
      localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'my-page', name: 'My departures', segments: [] }]));
    }, design);
    await page.route('**/basemaps.cartocdn.com/**', route => route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#281e17' } }] } }));
    await page.route('**/*.integration.sl.se/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/sites')) return route.fulfill({ json: [{ id: 9221, name: 'Gärdet', lat: 59.348086, lon: 18.102284, transport_modes: ['BUS', 'METRO'] }] });
      if (url.pathname.endsWith('/stop-finder')) return route.fulfill({ json: { locations: [{ type: 'stop', id: '9091001000009221', name: 'Gärdet', disassembledName: 'Gärdet', coord: [59.348086, 18.102284], productClasses: [5, 2] }] } });
      return route.fulfill({ json: { departures: [] } });
    });
    await page.route('**/overpass*/**', route => route.fulfill({ json: { elements: [] } }));
    await page.route('**/izrgqxgsuhogrukisfrd.supabase.co/**', route => route.fulfill({ json: [] }));
    await page.goto('/Nasta/');
    const dock = page.getByRole('navigation', { name: 'Page navigation' });
    await expect(dock.getByRole('button')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
    await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toHaveCount(1);
    await dock.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toHaveCount(0);
    const search = page.locator('.nearby-panel').getByRole('searchbox').or(page.locator('.nearby-panel').getByRole('textbox'));
    await search.fill('Gärdet');
    await page.locator(design === 'viola' ? '.map-drawer .stop-choice' : '.nearby-panel .station-card').filter({ hasText: 'Gärdet' }).click();
    const jump = page.getByRole('button', { name: 'Explore near Gärdet', exact: true });
    await jump.click();
    await expect(dock.getByRole('button', { name: 'Explore', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: /Near Gärdet.*Search another area/ })).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(jump).toBeVisible();
    await expect(dock.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => sessionStorage.getItem('unexpectedGeo'))).toBeNull();
    for (const [label, heading] of [['Explore', 'Explore'], ['Journeys', 'Journeys'], ['Explore', 'Explore'], ['Map', null]] as const) {
      const tab = dock.getByRole('button', { name: label, exact: true });
      // Exercise the same hit-testing path as an iPhone user.
      if (test.info().project.use.hasTouch) await tab.tap();
      else await tab.click();
      await expect(tab).toHaveAttribute('aria-current', 'page');
      if (heading) {
        const panel = page.getByRole('heading', { name: heading, exact: true });
        await expect(panel).toBeVisible();
        await expect(page.locator('.nearby-viewport')).not.toBeVisible();
      }
    }
    if (design === 'viola') {
      const map = page.locator('.nearby-map.fullscreen');
      await expect(map).toBeVisible();
      const pinch = await map.evaluate(element => {
        const gesture = new Event('gesturestart', { bubbles: true, cancelable: true });
        const multiTouch = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(multiTouch, 'touches', { value: [{}, {}] });
        return {
          gestureCancelled: !element.dispatchEvent(gesture),
          touchZoomCancelled: !element.dispatchEvent(multiTouch),
          pageZoomPreserved: document.querySelector('main')!.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true })),
          touchAction: getComputedStyle(element).touchAction,
        };
      });
      expect(pinch).toEqual({ gestureCancelled: true, touchZoomCancelled: true, pageZoomPreserved: true, touchAction: 'none' });
    }
    await dock.getByRole('button', { name: 'Departures' }).click();
    await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toBeVisible();
  });
}
