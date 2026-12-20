import { test, expect } from './support/mobileTest';
import { CommuterApp, defaultTestPage } from './support/commuterApp';

for (const design of ['classic', 'viola']) {
  for (const installed of [false, true]) {
    test(`${design}: all tabs reach the viewport edge in ${installed ? 'Home Screen' : 'browser'} mode`, { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
      await page.setViewportSize({ width: 430, height: 932 });
      await page.addInitScript(({ design, installed, savedPage }) => {
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: installed });
        localStorage.setItem('nasta_settings', JSON.stringify({ design, language: 'en', theme: 'dark', locationServicesEnabled: false }));
        localStorage.setItem('nasta_routes', JSON.stringify([savedPage]));
      }, { design, installed, savedPage: defaultTestPage });
      await new CommuterApp(page).mockDepartures();
      await page.route('**/v1/sites', route => route.fulfill({ json: [] }));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/Nasta/');
      const shell = page.locator('#main-content');
      const dock = page.getByRole('navigation', { name: 'Page navigation' });
      await expect(shell).toHaveCSS('position', installed ? 'fixed' : 'relative');
      await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"][content="black-translucent"]')).toHaveCount(0);

      if (installed) {
        // Desktop WebKit does not supply an iPhone home-indicator inset.
        await shell.evaluate(el => (el as HTMLElement).style.setProperty('--safe-area-inset-bottom', '34px'));
      }

      async function expectBottom(surface: ReturnType<typeof page.locator>, expectedInset: number) {
        await expect.poll(() => surface.evaluate((el, inset) => Math.abs(el.getBoundingClientRect().bottom + inset - window.innerHeight), expectedInset)).toBeLessThanOrEqual(1);
      }

      const rows = [
        ['Departures', '.scroll-container'],
        ['Map', design === 'viola' ? '.map-wrap.map-page:not([hidden])' : '.nearby-viewport'],
        ['Journeys', '.primary-surface:not([hidden])'],
        ['Explore', '.primary-surface:not([hidden])'],
      ];
      for (const [tab, selector] of rows) {
        const button = dock.getByRole('button', { name: tab, exact: true });
        await button.click();
        await expect(button).toHaveAttribute('aria-current', 'page');
        const surface = page.locator(selector).first();
        await expect(surface).toBeVisible();
        await expectBottom(surface, 0);
        await expectBottom(dock, installed ? 36 : 6);
      }

      // Reflow the shared shell with a retained map already in the page.
      await page.setViewportSize({ width: 430, height: 864 });
      await expectBottom(shell, 0);
      await expectBottom(dock, installed ? 36 : 6);
      await dock.getByRole('button', { name: 'Departures', exact: true }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.locator('.settings-overlay');
      await expect(settings).toBeVisible();
      await expectBottom(settings, 0);
      await page.getByRole('button', { name: 'Close settings' }).click();
      await expectBottom(dock, installed ? 36 : 6);
      await page.getByTestId('segment-row').first().locator('.card-main').click();
      const showRoute = page.getByRole('button', { name: /Show route/ }).first();
      await expect(showRoute).toBeVisible();
      // This test checks the dialog geometry, not WebKit's scroll-to-action behavior.
      await showRoute.dispatchEvent('click');
      const route = page.locator('dialog.trip-detail');
      await expect(route).toBeVisible();
      await expectBottom(route, 0);
    });
  }
}
