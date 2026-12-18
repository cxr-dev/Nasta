import { expect, test } from './support/mobileTest';

test('Viola carries its station photo, pill tabs and typography into Settings', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'settings-page', name: 'Arbete', segments: [] }]));
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en' }));
  });
  await page.goto('/Nasta/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  const title = dialog.locator('.sheet-title');
  await expect(title).toHaveCSS('font-family', /Viola/);
  const header = dialog.locator('.sheet-header');
  await expect(header).toHaveCSS('background-image', /radhuset-.*\.webp/);
  const features = dialog.getByRole('tab', { name: 'Features', exact: true });
  await expect(features).toHaveCSS('border-radius', '999px');
  expect((await features.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const themes = dialog.getByRole('tab', { name: 'Themes', exact: true });
  await themes.click();
  await expect(themes).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(header).toHaveCSS('background-image', /radhuset-.*\.webp/);
  await expect(dialog.getByRole('link', { name: /Frank Schulenburg/ })).toHaveCount(1);

  await dialog.getByRole('button', { name: /^Classic / }).click();
  await expect(header).toHaveCSS('background-image', 'none');
  await expect(dialog.getByRole('link', { name: /Frank Schulenburg/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close settings' }).click();
  await expect(dialog).toHaveCount(0);
});
