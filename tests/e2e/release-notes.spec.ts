import { test, expect } from './support/mobileTest';
import { latestRelease, RELEASE_SEEN_KEY } from '../../src/lib/releases';

test.use({ storageState: { cookies: [], origins: [] } });

test('announces the installed release once and keeps its history in Settings', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page, context }) => {
  await context.route('**/*.integration.sl.se/**', route => route.fulfill({ json: { departures: [] } }));
  await page.addInitScript(() => {
    if (!localStorage.getItem('nasta_settings')) localStorage.setItem('nasta_settings', JSON.stringify({ language: 'en', design: 'viola', theme: 'dark' }));
    if (!localStorage.getItem('nasta_routes')) localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'release-page', name: 'Home', segments: [] }]));
  });
  await page.goto('/Nasta/');
  const dialog = page.getByRole('dialog', { name: "What's new in Nästa", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('All updates in one place')).toBeVisible();
  await expect(dialog.getByText('30 December 2026')).toBeVisible();
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  const dismiss = dialog.getByRole('button', { name: 'Done', exact: true });
  expect((await dismiss.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await dismiss.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), RELEASE_SEEN_KEY)).toBe(latestRelease.id);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /What's new in Nästa Last updated/ }).click();
  const history = page.getByRole('dialog', { name: 'Release history', exact: true });
  await expect(history).toBeVisible();
  await expect(history.getByText('More room for navigation')).toBeVisible();
  await history.getByRole('button', { name: 'Close updates' }).click();
  await expect(history).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
});
