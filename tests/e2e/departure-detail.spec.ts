import { test, expect } from './support/mobileTest';
import { gardetShape, gardetShortcut, gardetStops } from '../fixtures/gardetRoute';

const origin = [59.34808, 18.10228];
const intermediate = [59.351, 18.101];
const end = [59.35741, 18.10237];
const sites = [
  { id: 9221, name: 'Gärdet', lat: origin[0], lon: origin[1], transport_modes: ['METRO'] },
  { id: 9220, name: 'Ropsten', lat: end[0], lon: end[1], transport_modes: ['METRO'] },
];

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.title.startsWith('line 1 draws')) return;
  const shape = !testInfo.title.includes('stops only');
  const coordinates = shape ? [origin, intermediate, end] : [origin, end];
  await page.route('**/*.integration.sl.se/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/stop-finder')) {
      const term = new URL(route.request().url()).searchParams.get('name_sf');
      return route.fulfill({ json: { locations: sites.filter(s => s.name === term).map(s => ({
        type: 'stop', id: '9091001000' + String(s.id).padStart(6, '0'), name: s.name, disassembledName: s.name, coord: [s.lat, s.lon],
      })) } });
    }
    if (path.endsWith('/trips')) return route.fulfill({ json: { journeys: [{ legs: [{
      transportation: { name: 'Metro 13', disassembledName: '13' },
      coords: coordinates,
      stopSequence: [[ 'Gärdet', origin ], [ 'Between', shape ? intermediate : [59.351, 18.096] ], [ 'Ropsten', end ]].map(([name, coord]) => ({
        type: 'platform', name, parent: { type: 'stop', disassembledName: name }, coord,
      })),
    }] }] } });
    if (path.includes('/departures')) return route.fulfill({ json: { departures: [{
      line: { designation: '13', name: '13', transport_mode: 'METRO' },
      direction_code: 1, destination: 'Ropsten', display: '7 min',
      scheduled: new Date(Date.now() + 420000).toISOString(),
      expected: new Date(Date.now() + 420000).toISOString(),
    }] } });
    return route.fulfill({ json: path.endsWith('/sites') ? sites : [] });
  });
  await page.route('**/basemaps.cartocdn.com/**', route => route.fulfill({ json: {
    version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f5e9d8' } }],
  } }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en', locationServicesEnabled: false }));
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'detail-page', name: 'Home', segments: [{
      id: 'detail-segment', line: '13', lineName: '13', transportType: 'metro',
      direction: { code: 1, destination: 'Ropsten', stopPointId: '' },
      fromStop: { id: 'sl:9221', siteId: '9221', name: 'Gärdet', coord: [59.34808, 18.10228] },
      toStop: { id: 'sl:9220', siteId: '9220', name: 'Ropsten', coord: [59.35741, 18.10237] },
    }] }]));
  });
  await page.goto('/Nasta/');
});

test('from saved departure: ticket, ordered stops, press to highlight, back to card', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page, context, browserName, isMobile }, testInfo) => {
  await page.getByTestId('segment-row').first().getByRole('button').first().click();
  const action = page.getByRole('button', { name: 'Show route', exact: false }).first();
  await action.click();
  const dialog = page.getByRole('dialog', { name: '13 towards Ropsten' });
  await expect(dialog.getByTestId('trip-ticket')).toContainText('Gärdet');
  await expect(dialog.getByRole('button', { name: 'Entire route' })).toBeVisible();
  await expect(dialog.getByText('Planned route', { exact: true })).toBeVisible();
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', /^M.+L.+/);
  await expect(dialog.getByRole('button', { name: 'Between', exact: true })).toHaveCount(1);
  await expect.poll(async () => {
    const label = await dialog.getByRole('button', { name: 'Gärdet', exact: true }).locator('.trip-pin-label').boundingBox();
    const drawer = await dialog.locator('.trip-drawer').boundingBox();
    return !!label && !!drawer && label.y + label.height <= drawer.y;
  }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('departure-ticket.png') });

  const handle = dialog.locator('.drawer-handle');
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (browserName === 'chromium' && isMobile) {
    const input = await context.newCDPSession(page);
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 4; i++) await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 25 * i }] });
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await input.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 90, { steps: 4 });
    await page.mouse.up();
  }
  const stops = dialog.getByTestId('trip-stop-list');
  await expect(stops).toBeVisible();
  expect(await stops.locator('li button span').allTextContents()).toEqual(['Gärdet', 'Between', 'Ropsten']);
  await page.screenshot({ path: testInfo.outputPath('departure-stops.png') });
  await stops.getByRole('button', { name: /Between/ }).click();
  await expect(stops).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Between', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(action).toBeFocused();
});

test('from the map drawer: open same ticket with stops only and retain selected station on Back', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Map', exact: true }).click();
  const drawer = page.getByRole('region', { name: 'Departure panel' });
  await drawer.getByRole('searchbox').fill('Gärdet');
  await drawer.getByRole('button', { name: /Gärdet/ }).first().click();
  const departure = drawer.getByRole('button', { name: /Show route: 13 Ropsten/ }).first();
  await departure.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '13 towards Ropsten' });
  await expect(dialog.getByTestId('trip-ticket')).toContainText('Gärdet');
  await expect(dialog.getByText('Showing stops only. Route line unavailable.')).toBeVisible();
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', '');
  await expect(dialog.getByRole('button', { name: 'Between', exact: true })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Show stops', exact: true }).last().click();
  await expect(dialog.getByTestId('trip-stop-list').locator('li')).toHaveCount(3);
  await page.evaluate(() => history.back());
  await expect(dialog).toHaveCount(0);
  await expect(drawer.getByRole('heading', { name: 'Gärdet' })).toBeVisible();
  await expect(departure).toBeFocused();
});

test('saved bus 2 shows the route toward Sofia with Barnängen as terminal', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  const from = [59.32994, 18.073259];
  const via = [59.31691, 18.07139];
  const terminal = [59.309777, 18.096741];
  const platform = (name: string, coord: number[], stopId?: string) => ({
    type: 'platform', name: name + ', Stockholm', coord,
    parent: { type: 'stop', name: name + ', Stockholm', disassembledName: name, properties: { stopId } },
  });
  const first = platform('Karl XII:s torg', from);
  const last = platform('Barnängen', terminal, '18010881');
  await page.route('**/v2/stop-finder?**', route => route.fulfill({ json: { locations: [
    { type: 'stop', id: '9091001000001299', name: 'Stockholm, Sofia', disassembledName: 'Sofia', coord: [59.309951, 18.096229] },
  ] } }));
  await page.route('**/v2/trips?**', route => route.fulfill({ json: { journeys: [{ legs: [{
    transportation: { disassembledName: '2', destination: { id: '18010881', name: 'Sofia' } },
    origin: first, destination: last, coords: [from, via, terminal],
    stopSequence: [first, platform('Slussen', via), last],
  }] }] } }));
  await page.route('**/sites/1023/departures?**', route => route.fulfill({ json: { departures: [{
    line: { designation: '2', name: '2', transport_mode: 'BUS' },
    direction_code: 1, destination: 'Sofia', display: '7 min',
    scheduled: new Date(Date.now() + 420000).toISOString(),
    expected: new Date(Date.now() + 420000).toISOString(),
  }] } }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'detail-page', name: 'Home', segments: [{
      id: 'bus-two', line: '2', lineName: '2', transportType: 'bus',
      direction: { code: 1, destination: 'Sofia', stopPointId: '' },
      fromStop: { id: 'sl:1023', siteId: '1023', name: 'Karl XII:s torg', coord: [59.32994, 18.073259] },
      toStop: { id: 'sl:1299', siteId: '1299', name: 'Sofia', coord: [59.309951, 18.096229] },
    }] }]));
  });
  await page.reload();
  await page.getByTestId('segment-row').first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '2 towards Sofia' });
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', /^M.+L.+/);
  await dialog.getByRole('button', { name: 'Show stops', exact: true }).last().click();
  await expect(dialog.getByTestId('trip-stop-list').locator('li').last()).toContainText('Barnängen');
});

test('returning from a touch-opened trip does not outline the entire departure list', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page, isMobile }) => {
  await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Map', exact: true }).click();
  const drawer = page.getByRole('region', { name: 'Departure panel' });
  await drawer.getByRole('searchbox').fill('Gärdet');
  await drawer.getByRole('button', { name: /Gärdet/ }).first().click();
  const departure = drawer.getByRole('button', { name: /Show route: 13 Ropsten/ }).first();
  const scroll = drawer.locator('.drawer-scroll');
  await expect(departure).toBeVisible();
  await scroll.focus();
  if (isMobile) await departure.tap(); else await departure.click();
  const dialog = page.getByRole('dialog', { name: '13 towards Ropsten' });
  await expect(dialog.getByTestId('trip-ticket')).toBeVisible();
  await expect(dialog.locator('.trip-drawer')).toBeFocused();
  if (isMobile) await dialog.getByRole('button', { name: 'Back', exact: true }).tap();
  else await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(scroll).not.toBeFocused();
  await expect(departure).toBeFocused();
  await expect(departure).toHaveCSS('outline-style', 'none');
});

test('the map explains an unavailable route and can retry without closing the ticket', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  let available = false;
  await page.route('**/v2/trips?**', route => route.fulfill({ json: { journeys: available ? [{ legs: [{
    transportation: { disassembledName: '13' },
    coords: [origin, intermediate, end],
    stopSequence: [
      { name: 'Gärdet', coord: origin },
      { name: 'Between', coord: intermediate },
      { name: 'Ropsten', coord: end },
    ],
  }] }] : [] } }));
  await page.getByTestId('segment-row').first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '13 towards Ropsten' });
  await expect(dialog.getByText('The route could not be displayed right now.')).toBeVisible();
  await expect(dialog.getByTestId('trip-ticket')).toBeVisible();
  available = true;
  await dialog.getByTestId('trip-route-map').getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', /^M.+L.+/);
  await expect(dialog.getByText('The route could not be displayed right now.')).toBeHidden();
});

test('line 1 draws to Essingetorget from Karta and saved departures, not just to Broparken', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  const from = [59.342929, 18.11035];
  const broparken = [59.32407, 17.994594];
  const essingetorget = [59.320559, 17.98844];
  const terminal = (name: string, coord: number[], stopId: string) => ({
    type: 'platform', name, coord, parent: { type: 'stop', disassembledName: name, properties: { stopId } },
  });
  const first = { name: 'Östhammarsgatan', coord: from };
  const partial = terminal('Broparken', broparken, '18010455');
  const end = terminal('Essingetorget', essingetorget, '18010736');
  const departures = [{ line: { designation: '1', name: '1', transport_mode: 'BUS' },
    direction_code: 1, destination: 'Stora Essingen', display: '7 min',
    scheduled: new Date(Date.now() + 420000).toISOString(),
    expected: new Date(Date.now() + 420000).toISOString() }];
  await page.route('**/*.integration.sl.se/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/sites')) return route.fulfill({ json: [
      { id: 1175, name: 'Östhammarsgatan', lat: from[0], lon: from[1], transport_modes: ['BUS'] },
    ] });
    if (url.pathname.includes('/departures')) return route.fulfill({ json: { departures } });
    if (url.pathname.endsWith('/stop-finder')) return route.fulfill({ json: { locations:
      url.searchParams.get('name_sf') === 'Östhammarsgatan' ? [
        { type: 'stop', id: '9091001000001175', name: 'Östhammarsgatan', disassembledName: 'Östhammarsgatan', coord: from, productClasses: [5] },
      ] : [
      { type: 'stop', id: '9091001000009811', name: 'Stora Essingen', disassembledName: 'Stora Essingen', isBest: true, coord: broparken },
      { type: 'stop', id: '9091001001001280', name: 'Stora Essingen (Essingetorget)', disassembledName: 'Stora Essingen (Essingetorget)', coord: essingetorget },
    ] } });
    if (url.pathname.endsWith('/trips')) {
      const qualified = url.searchParams.get('name_destination') === '9091001001001280';
      return route.fulfill({ json: { journeys: [{ legs: [{
        transportation: { disassembledName: '1', destination: { id: '18010736', name: 'Stora Essingen' } },
        origin: first, destination: qualified ? end : partial,
        coords: qualified ? [from, broparken, essingetorget] : [from, broparken],
        stopSequence: qualified ? [first, partial, end] : [first, partial],
      }] }] } });
    }
    return route.fulfill({ json: [] });
  });
  await page.route('**/basemaps.cartocdn.com/**', route => route.fulfill({ json: {
    version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f5e9d8' } }],
  } }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en', locationServicesEnabled: false }));
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'detail-page', name: 'Home', segments: [{
      id: 'bus-one', line: '1', lineName: '1', transportType: 'bus',
      direction: { code: 1, destination: 'Stora Essingen', stopPointId: '' },
      fromStop: { id: 'sl:1175', siteId: '1175', name: 'Östhammarsgatan', coord: [59.342929, 18.11035] },
      toStop: { id: 'sl:9811', siteId: '9811', name: 'Stora Essingen', coord: [59.324107, 17.993767] },
    }] }]));
  });
  await page.goto('/Nasta/');
  const navigation = page.getByRole('navigation', { name: 'Page navigation' });
  await navigation.getByRole('button', { name: 'Map', exact: true }).click();
  const drawer = page.getByRole('region', { name: 'Departure panel' });
  await drawer.getByRole('searchbox').fill('Östhammarsgatan');
  await drawer.getByRole('button', { name: /Östhammarsgatan/ }).first().click();
  await drawer.getByRole('button', { name: /Show route: 1 Stora Essingen/ }).first().click();
  const dialog = page.getByRole('dialog', { name: '1 towards Stora Essingen' });
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', /^M.+L.+L.+/);
  await dialog.getByRole('button', { name: 'Show stops', exact: true }).last().click();
  await expect(dialog.getByTestId('trip-stop-list').locator('li').last()).toContainText('Essingetorget');
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await navigation.getByRole('button', { name: 'Departures', exact: true }).click();
  const home = page.locator('.home-nearby');
  await expect(home.locator('.home-nearby-map')).toHaveAttribute('data-has-route', 'true');
  await home.getByRole('button', { name: 'Expand map fullscreen' }).click();
  const homeMap = page.getByRole('dialog', { name: 'Around Östhammarsgatan' });
  await expect(homeMap.locator('.home-nearby-map')).toHaveAttribute('data-has-route', 'true');
  await homeMap.getByRole('button', { name: 'Minimize map' }).click();
  await page.getByTestId('segment-row').first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  await expect(dialog.locator('.trip-route-path')).toHaveAttribute('d', /^M.+L.+L.+/);
});

test('line 1 draws the official Gärdet route over central stops rather than a shortcut', { tag: ['@mobile-core', '@mobile-smoke'] }, async ({ page }) => {
  const localStop = { id: 9221, name: 'Gärdet', lat: origin[0], lon: origin[1], transport_modes: ['BUS', 'METRO'] };
  const last = gardetStops.at(-1)!;
  const sequence = gardetStops.map(stop => ({
    ...stop, type: 'platform', parent: { type: 'stop', disassembledName: stop.name,
      properties: stop.name === last.name ? { stopId: '18010736' } : undefined },
  }));
  function busLeg(coords: number[][]) {
    return { transportation: { disassembledName: '1', destination: { id: '18010736', name: 'Stora Essingen' } },
      origin: sequence[0], destination: sequence.at(-1), coords, stopSequence: sequence };
  }
  await page.route('**/*.integration.sl.se/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/sites')) return route.fulfill({ json: [localStop] });
    if (url.pathname.includes('/departures')) return route.fulfill({ json: { departures: [{
      line: { designation: '1', name: '1', transport_mode: 'BUS' }, direction_code: 1, destination: 'Stora Essingen',
      display: '7 min', scheduled: new Date(Date.now() + 420000).toISOString(),
      expected: new Date(Date.now() + 420000).toISOString(),
    }] } });
    if (url.pathname.endsWith('/stop-finder')) {
      const term = url.searchParams.get('name_sf');
      return route.fulfill({ json: { locations: term === 'Gärdet' ? [{
        type: 'stop', id: '9091001000009221', name: term, disassembledName: term, coord: origin, productClasses: [5, 2],
      }] : term === 'Stora Essingen' ? [{
        type: 'stop', id: '9091001001001280', name: term, disassembledName: term, coord: last.coord,
      }] : [] } });
    }
    if (url.pathname.endsWith('/trips')) return route.fulfill({ json: { journeys: [
      { legs: [busLeg(gardetShortcut)] },
      ...(url.searchParams.has('max_changes') ? [] : [{ legs: [busLeg(gardetShape)] }]),
    ] } });
    return route.fulfill({ json: [] });
  });
  await page.route('**/basemaps.cartocdn.com/**', route => route.fulfill({ json: {
    version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f5e9d8' } }],
  } }));
  await page.addInitScript(() => {
    localStorage.setItem('nasta_settings', JSON.stringify({ design: 'viola', theme: 'dark', language: 'en', locationServicesEnabled: false }));
    localStorage.setItem('nasta_routes', JSON.stringify([{ id: 'g-route', name: 'Home', segments: [{
      id: 'line-one', line: '1', lineName: '1', transportType: 'bus',
      direction: { code: 1, destination: 'Stora Essingen', stopPointId: '' },
      fromStop: { id: 'sl:9221', siteId: '9221', name: 'Gärdet', coord: [59.34808, 18.10228] },
      toStop: { id: 'sl:9811', siteId: '9811', name: 'Stora Essingen', coord: [59.324107, 17.993767] },
    }] }]));
  });
  await page.goto('/Nasta/');
  await page.getByRole('navigation', { name: 'Page navigation' }).getByRole('button', { name: 'Map', exact: true }).click();
  const drawer = page.getByRole('region', { name: 'Departure panel' });
  await drawer.getByRole('searchbox').fill('Gärdet');
  await drawer.getByRole('button', { name: /Gärdet/ }).first().click();
  await drawer.getByRole('button', { name: /Show route: 1 Stora Essingen/ }).first().click();
  const dialog = page.getByRole('dialog', { name: '1 towards Stora Essingen' });
  await expect(dialog.getByText('Planned route', { exact: true })).toBeVisible();
  await expect.poll(async () => ((await dialog.locator('.trip-route-path').getAttribute('d'))?.match(/[ML]/g) ?? []).length)
    .toBe(gardetShape.length);
  await dialog.getByRole('button', { name: 'Show stops', exact: true }).last().click();
  const list = dialog.getByTestId('trip-stop-list');
  await expect(list.locator('li')).toHaveCount(gardetStops.length);
  await expect(list.locator('li').nth(8)).toContainText('Regeringsgatan');
  await expect(list.locator('li').last()).toContainText('Essingetorget');
});
