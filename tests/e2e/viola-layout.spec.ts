import { test, expect } from './support/mobileTest';
import { wcagContrast } from '../../src/themes';

test.beforeEach(async ({ page }) => {
  await page.route('**/*.integration.sl.se/**', route => {
    const path = new URL(route.request().url()).pathname;
    const sites = [
      { id: 100, name: 'Rådhuset', lat: 59.3305, lon: 18.0427, transport_modes: ['METRO'] },
      { id: 200, name: 'T-Centralen', lat: 59.331, lon: 18.058, transport_modes: ['METRO'] },
      { id: 300, name: 'Fridhemsplan', lat: 59.332, lon: 18.03, transport_modes: ['METRO'] },
    ];
    const departures = [6, 9, 16].map(minutes => ({
      line: { designation: '10', transport_mode: 'METRO' },
      direction_code: 1,
      destination: 'Kungsträdgården',
      display: `${minutes} min`,
      scheduled: new Date(Date.now() + minutes * 60_000).toISOString(),
      expected: new Date(Date.now() + minutes * 60_000).toISOString(),
    }));
    return route.fulfill({ json: path.includes('departures') ? { departures } : path.endsWith('/sites') ? sites : [] });
  });
  await page.route('**/izrgqxgsuhogrukisfrd.supabase.co/**', route => route.fulfill({ json: [] }));
  await page.route('**/overpass-api.de/**', route => route.fulfill({ json: { elements: [] } }));
  await page.route('**/basemaps.cartocdn.com/gl/*/style.json', route => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f0e4d3' } }] },
  }));
  await page.addInitScript(() => {
    if (localStorage.getItem('nasta_routes')) return;
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'light', language: 'en' }));
    localStorage.setItem('nasta_routes', JSON.stringify([{
      id: 'viola-page', name: 'Arbete', segments: [{
        id: 'viola-segment', line: '10', lineName: 'Blå linjen', transportType: 'metro',
        direction: { code: 1, destination: 'Kungsträdgården', stopPointId: '' },
        fromStop: { id: 'sl:100', siteId: '100', name: 'Rådhuset', coord: [59.3305, 18.0427] },
        toStop: { id: 'sl:200', siteId: '200', name: 'Kungsträdgården' },
      }],
    }]));
  });
});

test('Viola separates saved departures from map exploration', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page, browserName }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/Nasta/');
  const home = page.locator('.home-nearby');
  const savedHeading = page.getByRole('heading', { name: 'Arbete', exact: true });
  await expect(savedHeading).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Saved journeys', exact: true })).toHaveCount(0);
  expect(await savedHeading.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(await home.evaluate(el => el.getBoundingClientRect().top));
  await expect(home.locator('.home-nearby-heading')).toContainText('Around Rådhuset');
  await expect(home.locator('.home-nearby-heading')).toContainText('Centered on a saved departure stop');
  await expect(home.locator('.home-nearby-ticket')).toContainText('6 min');
  await expect(home.locator('.home-nearby-row')).toHaveCount(2);
  const markers = home.locator('.nearby-stop-marker-card');
  await expect(markers).toHaveCount(3);
  await expect.poll(() => home.locator('.home-nearby-ticket').evaluate(el => getComputedStyle(el).fontFamily)).toContain('Viola');
  expect(await home.locator('h2').evaluate(el => getComputedStyle(el).fontWeight)).toBe('600');
  expect(await page.locator('.content-section-heading h2').first().evaluate(el => getComputedStyle(el).fontWeight)).toBe('600');
  if (browserName === 'chromium') {
    // A computed font-family alone cannot detect missing glyphs and mixed fonts.
    await page.evaluate(() => document.fonts.ready);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.home-board-heading h1' });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every(font => font.isCustomFont && font.familyName.startsWith('DM Sans'))).toBe(true);
    await cdp.detach();
  }
  await expect(page.getByRole('region', { name: 'Saved departures', exact: true })).toBeVisible();
  const homeCanvas = await home.locator('canvas').elementHandle();
  await home.getByRole('button', { name: 'Expand map fullscreen' }).click();
  const mapDialog = page.getByRole('dialog', { name: 'Around Rådhuset' });
  await expect(mapDialog).toBeVisible();
  await expect.poll(() => mapDialog.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBe(844);
  await expect(page.locator('.nearby-viewport:not([aria-hidden="true"])')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(mapDialog).toBeVisible();
  await mapDialog.getByRole('button', { name: 'Minimize map' }).click();
  await expect(mapDialog).toHaveCount(0);
  expect(await home.locator('canvas').evaluate((el, retained) => el === retained, homeCanvas)).toBe(true);
  expect(await page.locator('.page-chrome').evaluate(el => el.getBoundingClientRect().x)).toBe(0);
  expect(await page.locator('.page-chrome').evaluate(el => el.getBoundingClientRect().width)).toBe(390);
  await home.getByRole('button', { name: 'T-Centralen', exact: true }).click();
  await expect(home.locator('.home-nearby-heading')).toContainText('Around Rådhuset');
  await expect(home.locator('.home-nearby-departure-heading')).toContainText('T-Centralen');
  await expect(home.getByRole('button', { name: 'T-Centralen', exact: true })).toHaveClass(/selected/);
  const savedDeparture = page.locator('.content-section .card-main, .content-section .station-card-main').first();
  await savedDeparture.click();
  const routeHeading = page.locator('.route-stops-title').first();
  await expect(routeHeading).toHaveText('Stops along the route');
  await expect(routeHeading).toHaveCSS('font-weight', '600');
  await expect(routeHeading).toHaveCSS('font-family', /Viola/);
  await savedDeparture.click();
  await home.locator('.home-nearby-row').first().click();
  await expect(home.locator('.home-nearby-ticket')).toContainText('9 min');

  await home.getByRole('button', { name: 'Browse stops', exact: true }).click();
  const nearbySearch = page.locator('.nearby-panel').getByRole('searchbox', { name: 'Search stops' });
  await expect(nearbySearch).toBeInViewport();
  await page.locator('.primary-dock button').first().click();
  await expect(home.getByRole('button', { name: 'Browse stops', exact: true })).toBeInViewport();

  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('.scroll-container').evaluate(el => { el.scrollTop = 0; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const map = home.locator('.home-nearby-map');
    await expect.poll(async () => {
      const bounds = await map.boundingBox();
      for (const marker of await markers.all()) {
        const rect = await marker.boundingBox();
        if (!rect || !bounds || rect.x < bounds.x - 1 || rect.x + rect.width > bounds.x + bounds.width + 1) return false;
      }
      return true;
    }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`viola-light-${width}.png`) });
  }

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Themes' }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.locator('.settings-overlay')).toBeHidden();
  await expect(home.locator('.nearby-map')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const badgeColors = await home.locator('.home-nearby-row-line').first().evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    const style = getComputedStyle(element);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg');
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = style.backgroundColor;
    context.fillRect(0, 0, 1, 1);
    const hex = () => '#' + Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map(channel => channel.toString(16).padStart(2, '0')).join('');
    const background = hex();
    context.fillStyle = style.color;
    context.fillRect(0, 0, 1, 1);
    return { foreground: hex(), background };
  });
  expect(wcagContrast(badgeColors.foreground, badgeColors.background)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: testInfo.outputPath('viola-dark-820.png') });
  for (const width of [1392, 390]) {
    await page.setViewportSize({ width, height: 753 });
    await home.getByRole('button', { name: 'Browse stops', exact: true }).click();
    await expect(nearbySearch).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`viola-browse-dark-${width}.png`) });
    await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Departures', exact: true }).click();
    await expect(home.getByRole('button', { name: 'Browse stops', exact: true })).toBeInViewport();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await home.locator('.home-nearby-ticket').click();
  await expect(page.locator('.board-panel')).toContainText('T-Centralen');
  await expect(page.locator('.board-panel .departure-card').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Viola dock stays visible and usable in Manage pages', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Nasta/');
  const dock = page.getByRole('navigation', { name: 'Page navigation' });
  const manage = page.getByRole('button', { name: 'Manage pages' });
  const editor = page.getByRole('region', { name: 'Manage pages' });

  await manage.click();
  await expect(editor).toBeVisible();
  const editorDock = dock;
  await expect(editorDock).toBeInViewport();
  await expect(editorDock.getByRole('button', { name: 'Manage pages' })).toHaveCount(0);
  await editorDock.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(page.locator('.nearby-panel').getByRole('searchbox', { name: 'Search stops' })).toBeInViewport();

  await dock.getByRole('button', { name: 'Departures', exact: true }).click();
  await manage.click();
  await expect(editor).toBeVisible();
  await editorDock.getByRole('button', { name: 'Departures', exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Arbete', exact: true })).toBeInViewport();

  await manage.click();
  await expect(editor).toBeVisible();
  await editor.getByRole('button', { name: 'Close editor' }).click();
  await expect(editor).toBeHidden();
});

test('Viola opens Manage pages without fading or swapping surfaces on mobile', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  let releaseEditor = () => {};
  const waitForEditor = new Promise<void>(resolve => { releaseEditor = resolve; });
  await page.route('**/assets/PageEditor-*.js', async route => {
    await waitForEditor;
    await route.continue();
  });
  const manage = page.getByRole('button', { name: 'Manage pages' });
  const editor = page.getByRole('region', { name: 'Manage pages' });
  const editorDock = page.getByRole('navigation', { name: 'Page navigation' });

  try {
    await page.goto('/Nasta/');
    await manage.click();
    await expect(editor).toBeVisible();
    await expect(editor.getByRole('status')).toHaveText('Loading');
    await expect(editor).toHaveCSS('transition-property', 'none');
    await expect(editorDock).toBeInViewport();
    const dialog = await editor.elementHandle();
    const dockPosition = await editorDock.boundingBox();
    releaseEditor();
    await expect(editor.getByRole('region', { name: 'Pages' })).toBeVisible();
    expect(await editor.evaluate((element, original) => element === original, dialog)).toBe(true);
    expect(await editorDock.boundingBox()).toEqual(dockPosition);

    await editor.getByRole('button', { name: 'Close editor' }).click();
    await expect(editor).toBeHidden();
    await manage.click();
    await expect(editor).toHaveCSS('transform', 'none');
    await expect(editorDock).toBeInViewport();
  } finally {
    releaseEditor();
  }
});

test('Viola Manage pages shares the Nearby header and its transit tools', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Nasta/');
  const dock = page.getByRole('navigation', { name: 'Page navigation' });
  await dock.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('button', { name: 'Show list', exact: true }).click();
  const nearbyHeader = page.locator('.nearby-list-screen header');
  await expect(nearbyHeader.getByRole('button', { name: 'SL map' })).toBeVisible();
  const nearbyPhoto = await nearbyHeader.evaluate(element => getComputedStyle(element).backgroundImage);
  expect(nearbyPhoto).toContain('radhuset');

  await dock.getByRole('button', { name: 'Departures', exact: true }).click();
  await page.getByRole('button', { name: 'Manage pages' }).click();
  const editor = page.getByRole('region', { name: 'Manage pages' });
  const header = editor.locator('header');
  await expect(header.getByRole('heading', { name: 'Manage pages' })).toBeInViewport();
  await expect(header).toHaveCSS('background-image', nearbyPhoto);
  await expect(header.getByRole('button', { name: 'Tickets' })).toBeInViewport();
  await expect(header.getByRole('button', { name: 'Close editor' })).toBeFocused();
  await expect(dock).toBeInViewport();

  await header.getByRole('button', { name: 'SL map' }).click();
  const map = page.getByRole('dialog', { name: 'Railway map' });
  await expect(map).toBeVisible();
  await expect(editor).toBeHidden();
  await map.getByRole('button', { name: 'Back' }).click();
  await expect(map).toBeHidden();
  await expect(header.getByRole('heading', { name: 'Manage pages' })).toBeVisible();

  await header.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(editor).toBeHidden();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.getByRole('button', { name: 'Manage pages' }).click();
  await header.getByRole('button', { name: 'Close editor' }).click();
  await expect(editor).toBeHidden();
});

test('Browse stops handles departures sharing a line, direction and minute', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1392, height: 753 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/sites/*/departures*', route => route.fulfill({ json: {
    departures: [6, 6, 9].map(minutes => ({
      line: { designation: '10', transport_mode: 'METRO' }, direction_code: 1,
      destination: 'Kungsträdgården', display: `${minutes} min`,
      expected: new Date(Date.now() + minutes * 60_000).toISOString(),
    })),
  } }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en' }));
  });
  await page.goto('/Nasta/');
  await expect(page.locator('.home-nearby-ticket')).toBeVisible();
  await expect(page.locator('.home-nearby .nearby-map')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: 'Browse stops', exact: true }).click();
  await expect(page.locator('.deck-moving')).toHaveCount(0);
  await expect(page.locator('.nearby-panel').getByRole('searchbox', { name: 'Search stops' })).toBeInViewport();
  await page.getByRole('button', { name: 'Show list', exact: true }).click();
  const station = page.locator('.nearby-panel .station-card').first();
  await expect(station.locator('.departure-preview')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('browse-stops-coincident-departures.png') });
  await station.click();
  const boardRows = page.locator('.board-panel .station-board-panel');
  await expect(boardRows).toHaveCount(3);
  const secondDeparture = boardRows.nth(1).getByRole('button');
  await secondDeparture.click();
  const tripDetail = page.getByRole('dialog', { name: '10 towards Kungsträdgården' });
  await expect(tripDetail.getByTestId('trip-ticket')).toContainText('Kungsträdgården');
  await tripDetail.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(tripDetail).toHaveCount(0);
  await expect(secondDeparture).toBeFocused();
  await expect(boardRows).toHaveCount(3);
  await page.locator('.board-panel').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.nearby-panel').getByRole('textbox', { name: 'Search stops' })).toBeInViewport();
  await page.locator('.nearby-panel').getByRole('button', { name: 'Back to pages' }).click();
  await expect(page.getByRole('button', { name: 'Browse stops', exact: true })).toBeInViewport();
  expect(errors).toEqual([]);
});

test('Viola home fits three departures above the dock and has one editor entry', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Nasta/');
  await page.evaluate(() => {
    const pages = JSON.parse(localStorage.getItem('nasta_routes')!);
    const example = pages[0].segments[0];
    pages[0].name = 'Mina avgångar';
    pages[0].segments = Array.from({ length: 5 }, (_, i) => ({
      ...example, id: `compact-${i}`,
      fromStop: { ...example.fromStop, siteId: String(100 + i), name: ['Rådhuset', 'T-Centralen', 'Fridhemsplan', 'Kungsträdgården', 'Sundbybergs centrum'][i] },
    }));
    localStorage.setItem('nasta_routes', JSON.stringify(pages));
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en', groupingMode: 'station' }));
  });
  await page.reload();
  const home = page.locator('.page-slot:not(.page-slot-preview) .departures-view');
  const dock = page.getByRole('navigation', { name: 'Page navigation' });
  const rows = home.locator('.content-section .departure-card.compact');
  await expect(rows).toHaveCount(5);
  await expect(rows.first().locator('.station-clock-times')).toContainText('Then');
  await expect(home.getByRole('heading', { name: 'Mina avgångar' })).toBeVisible();
  await expect(home.getByRole('group', { name: 'Saved views' })).toHaveCount(0);
  await expect(home.locator('.section-count')).toHaveCount(0);
  await expect(home.locator('.content-section-heading')).toHaveClass(/section-heading-sr-only/);
  await expect(dock).toContainText('Departures');
  await expect(dock).toContainText('Map');
  await expect(dock.getByRole('button')).toHaveText(['Departures', 'Map', 'Journeys', 'Explore']);
  const controls = home.locator('.hero-tools');
  await controls.locator('summary').click();
  await expect(controls.getByRole('button', { name: 'Open SL tickets' })).toBeVisible();
  await expect(controls.getByRole('button', { name: 'SL network map' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toHaveCount(1);
  await home.getByRole('heading', { name: 'Mina avgångar' }).click();
  await expect(controls).not.toHaveAttribute('open', '');
  const bounds = await dock.boundingBox();
  for (const row of await rows.all().then(all => all.slice(0, 3))) {
    const rect = await row.boundingBox();
    expect(rect!.y + rect!.height).toBeLessThan(bounds!.y);
  }
  expect(await page.locator('.scroll-container').evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThan(bounds!.y + bounds!.height);
  const followup = rows.first().locator('.station-clock-times');
  for (const theme of ['dark', 'light', 'dark']) {
    const currentTheme = await page.locator('html').getAttribute('data-theme');
    if (currentTheme !== theme) {
      await page.evaluate((theme) => {
        const settings = JSON.parse(localStorage.getItem('nasta_settings')!);
        localStorage.setItem('nasta_settings', JSON.stringify({ ...settings, theme }));
      }, theme);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(followup).toContainText('Then');
    const colors = await followup.evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      const hex = (color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return '#' + Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(channel => channel.toString(16).padStart(2, '0')).join('');
      };
      return { fg: hex(getComputedStyle(el).color), bg: hex(getComputedStyle(document.querySelector('.scroll-container')!).backgroundColor) };
    });
    expect(wcagContrast(colors.fg, colors.bg)).toBeGreaterThanOrEqual(4.5);
  }
  await page.screenshot({ path: testInfo.outputPath('compact-home-dark.png') });
  const add = home.getByRole('button', { name: '+ Add', exact: true });
  await expect(add).toHaveCount(1);
  await add.click();
  await expect(page.locator('.quick-add-drawer')).toBeVisible();
  await page.getByRole('button', { name: 'Close add form' }).click();
  await expect(page.locator('.quick-add-drawer')).toBeHidden();
  await dock.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('.nearby-panel')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Manage pages', exact: true })).toHaveCount(0);
});


test('Viola shares a bottom inset without clipping the home or pages scroll areas', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Nasta/');
  await page.evaluate(() => {
    const [page] = JSON.parse(localStorage.getItem('nasta_routes')!);
    const [segment] = page.segments;
    page.segments = Array.from({ length: 10 }, (_, index) => ({
      ...segment, id: `tail-${index}`, sortOrder: index,
    }));
    localStorage.setItem('nasta_routes', JSON.stringify([page, ...Array.from({ length: 14 }, (_, index) => ({
      id: `page-tail-${index}`, name: `Page ${index + 2}`, segments: [],
    }))]));
  });
  await page.reload();
  const app = page.locator('main');
  const dock = page.getByRole('navigation', { name: 'Page navigation' });
  const scroll = page.locator('.scroll-container');
  await expect(dock).toBeVisible();
  const bottomGap = () => dock.evaluate(el => el.closest('main')!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
  await page.locator('html').evaluate(el => el.style.setProperty('--safe-area-inset-bottom', '0px'));
  await expect.poll(bottomGap).toBeCloseTo(6, 0);
  await page.locator('html').evaluate(el => el.style.setProperty('--safe-area-inset-bottom', '34px'));
  await expect.poll(bottomGap).toBeCloseTo(36, 0);
  const dockBox = (await dock.boundingBox())!;
  const dockBottom = dockBox.y + dockBox.height;
  expect(await scroll.evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThan(dockBottom);

  const rows = page.locator('.page-slot:not(.page-slot-preview) .departure-card.compact');
  await expect(rows).toHaveCount(10);
  // Align a departure with the dock: it still paints next to the floating bar.
  await rows.last().evaluate(el => {
    const scroller = el.closest('.scroll-container')!;
    const bar = document.querySelector('.primary-dock')!.getBoundingClientRect();
    scroller.scrollTop += el.getBoundingClientRect().top + 14 - bar.top - 10;
  });
  await expect.poll(() => rows.last().evaluate(el => {
    const row = el.getBoundingClientRect();
    const bar = document.querySelector('.primary-dock')!.getBoundingClientRect();
    const y = Math.max(row.top + 2, bar.top + 2);
    return y < Math.min(row.bottom, bar.bottom) && el.contains(document.elementFromPoint(row.left + 5, y));
  })).toBe(true);
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await rows.last().evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(dockBox.y);

  await dock.getByRole('button', { name: 'Map', exact: true }).click();
  const map = page.locator('.map-wrap.map-page:not([hidden])');
  await expect(map.locator('canvas')).toBeVisible();
  const rect = (await map.boundingBox())!;
  expect(rect.y + rect.height).toBeGreaterThan(dockBottom);
  const drawer = map.getByRole('region', { name: 'Departure panel' });
  await expect.poll(async () => {
    const bounds = (await drawer.boundingBox())!;
    return dockBox.y - bounds.y - bounds.height;
  }).toBeCloseTo(8, 0);
  expect(await dock.boundingBox()).toEqual(dockBox);

  await dock.getByRole('button', { name: 'Departures', exact: true }).click();
  await page.getByRole('button', { name: 'Manage pages' }).click();
  const editor = page.getByRole('region', { name: 'Manage pages' });
  const list = editor.getByRole('region', { name: 'Pages', exact: true });
  await expect(list).toBeVisible();
  expect(await list.evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThan(dockBottom);
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await list.locator('.add-btn').evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(dockBox.y);
  expect(await dock.boundingBox()).toEqual(dockBox);

  await dock.getByRole('button', { name: 'Departures', exact: true }).click();
  await app.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dock).toBeHidden();
  await page.getByRole('button', { name: 'Close settings' }).click();
  expect(await dock.boundingBox()).toEqual(dockBox);
});
