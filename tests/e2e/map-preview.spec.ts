import { expect, test, type Page } from "@playwright/test";

// Production-only regression: maplibre-gl v6.1.0 ships its web worker as a
// separate file. When bundled without Vite's ?worker&url pipeline the worker
// resolves to an un-hashed assets/maplibre-gl-worker.mjs that the build never
// emits -> 404 -> silent dead worker -> zero vector-tile requests -> blank map.
// This spec runs against `vite preview` (production build) and fails on the
// broken implementation: the worker chunk is never fetched and no .pbf tile
// request is ever initiated. Dev server serves the worker from node_modules,
// so this failure does NOT reproduce under `pnpm run dev`.

// Minimal valid empty MVT tile: a single empty layer message (protobuf
// 0x1a = field 3 wire 2, length 0). Parses cleanly, zero features, no errors.
const EMPTY_MVT = Buffer.from("1a00", "hex");

async function openApp(page: Page, design?: "viola") {
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.route("**/*.integration.sl.se/**", async (route) => {
    const url = route.request().url();
    if (url.includes("departures")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          // A card is only expandable when it has departures; an empty list
          // would keep the card collapsed and MapPreview never mounts.
          departures: [
            {
              line: { designation: "14" },
              direction_code: 1,
              destination: "Mörby centrum",
              display: "3 min",
              expected: new Date(Date.now() + 180_000).toISOString(),
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        url.includes("journeyplanner") || url.includes("trip")
          ? { trips: [] }
          : [],
      ),
    });
  });

  // Style carries a source-backed vector layer so the worker MUST fetch tiles.
  // A background-only layer would not consume the source and would let a dead
  // worker pass unnoticed.
  await page.route("**/basemaps.cartocdn.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        version: 8,
        sources: {
          mock: {
            type: "vector",
            tiles: ["/mock-tiles/{z}/{x}/{y}.pbf"],
            attribution: "© CARTO, © OpenStreetMap contributors",
          },
        },
        layers: [
          {
            id: "mock-circle",
            type: "circle",
            source: "mock",
            "source-layer": "mock-layer",
            paint: { "circle-color": "#ff0000" },
          },
        ],
      }),
    }),
  );

  await page.route("**/mock-tiles/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-protobuf",
      body: EMPTY_MVT,
    }),
  );

  await page.addInitScript((design) => {
    localStorage.setItem(
      "nasta_settings",
      JSON.stringify({ theme: "light", language: "en", design }),
    );
    localStorage.setItem(
      "nasta_routes",
      JSON.stringify([
        {
          id: "map-page",
          name: "Map test",
          segments: [
            {
              id: "map-segment",
              line: "14",
              lineName: "14",
              direction: {
                code: 1,
                destination: "Mörby centrum",
                stopPointId: "",
              },
              fromStop: {
                id: "from",
                name: "Kungsträdgården",
                siteId: "009340",
                coord: [59.330797, 18.07334],
              },
              toStop: { id: "to", name: "Mörby centrum", siteId: "456" },
              transportType: "metro",
            },
          ],
        },
      ]),
    );
  }, design);

  await page.goto("/Nasta/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".page-slot:not(.page-slot-preview) h1.page-title")).toBeVisible({ timeout: 15_000 });
}

test("MapPreview worker is bundled, fetched 200, and loads vector tiles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));

  // Negative guard: the broken build requests an un-hashed worker.mjs the
  // bundle never emits. Track it so the failure mode is explicit.
  let unhashedWorkerRequested: string | null = null;

  page.on("request", (request) => {
    if (request.url().includes("/assets/maplibre-gl-worker.mjs")) {
      unhashedWorkerRequested = request.url();
    }
  });

  const workerPromise = page.waitForEvent("worker", {
    predicate: (worker) =>
      /\/maplibre-gl-worker-[A-Za-z0-9_-]+\.js(?:\?.*)?$/.test(worker.url()),
    timeout: 20_000,
  });
  const tileRequest = page.waitForRequest(
    (request) => request.url().includes("/mock-tiles/"),
    { timeout: 20_000 },
  );

  await openApp(page);

  // Expanding a departure with known coordinates renders its map immediately.
  await page.locator(".card-main").first().click();

  const worker = await workerPromise;
  expect(worker.url()).toMatch(
    /\/maplibre-gl-worker-[A-Za-z0-9_-]+\.js(?:\?.*)?$/,
  );
  expect(unhashedWorkerRequested).toBeNull();

  const workerAssetResponse = await page.context().request.get(worker.url());
  expect(workerAssetResponse.status()).toBe(200);

  // A live worker initiates at least one vector-tile request.
  await tileRequest;

  await expect(page.locator("canvas.maplibregl-canvas")).toBeAttached();
  const stopMarker = page.locator(".nearby-stop-marker");
  await expect(stopMarker).toHaveCSS("position", "absolute");
  await expect(stopMarker).not.toHaveCSS("transform", "none");
  const attribution = page.locator(".maplibregl-ctrl-attrib");
  await expect(attribution).toBeVisible();
  await expect(attribution).not.toHaveClass(/maplibregl-compact-show/);
  const attributionButton = attribution.locator(".maplibregl-ctrl-attrib-button");
  const map = page.locator(".nearby-map");
  const [buttonBox, mapBox] = await Promise.all([attributionButton.boundingBox(), map.boundingBox()]);
  expect(buttonBox?.width).toBeCloseTo(24, 0);
  expect(buttonBox?.height).toBeCloseTo(24, 0);
  expect(mapBox!.x + mapBox!.width - (buttonBox!.x + buttonBox!.width)).toBeCloseTo(6, 0);
  expect(mapBox!.y + mapBox!.height - (buttonBox!.y + buttonBox!.height)).toBeCloseTo(6, 0);
  await expect(attributionButton).toHaveAttribute("aria-label", /attribution/i);
  await expect.poll(() => attribution.evaluate((element) => {
    const before = getComputedStyle(element, "::before");
    const button = element.querySelector(".maplibregl-ctrl-attrib-button");
    return {
      beforeHeight: before.height,
      beforeWidth: before.width,
      buttonBackgroundSize: button ? getComputedStyle(button).backgroundSize : "",
    };
  })).toEqual({ beforeHeight: "20px", beforeWidth: "20px", buttonBackgroundSize: "18px 18px" });
  await attributionButton.click();
  await expect(attribution).toHaveClass(/maplibregl-compact-show/);
  await expect(attribution.locator(".maplibregl-ctrl-attrib-inner")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("keeps the embedded map scrollable and reserves gestures for fullscreen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await openApp(page);
  await page.locator(".card-main").first().click();

  const canvas = page.locator("canvas.maplibregl-canvas");
  const expandButton = page.getByRole("button", { name: "Expand map fullscreen" });
  const scrollContainer = page.locator(".scroll-container");

  await expect(canvas).toHaveCSS("touch-action", "auto");
  const expandBox = await expandButton.boundingBox();
  expect(expandBox?.width).toBeGreaterThanOrEqual(44);
  expect(expandBox?.height).toBeGreaterThanOrEqual(44);

  await scrollContainer.evaluate((element) => { element.scrollTop = 0; });
  await canvas.hover({ position: { x: 20, y: 110 } });
  await page.mouse.wheel(0, 300);
  await expect.poll(() => scrollContainer.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await expandButton.scrollIntoViewIfNeeded();
  await expandButton.click();
  await expect(page.getByRole("dialog", { name: "Stop location" })).toBeVisible();
  await expect(canvas).toHaveCSS("touch-action", "none");
});

test("keeps the departure expand control inside its preview when a standalone safe area is present", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.locator(".card-main").first().click();

  const map = page.locator(".map-container");
  const expand = page.getByRole("button", { name: "Expand map fullscreen" });
  await map.evaluate((element) => element.style.setProperty("--map-control-safe-top", "47px"));

  const embeddedMap = await map.boundingBox();
  const embeddedExpand = await expand.boundingBox();
  expect(embeddedExpand!.y - embeddedMap!.y).toBeCloseTo(8, 0);

  await expand.click();
  const back = page.getByRole("button", { name: "Back" });
  await expect(back).toBeVisible();
  expect((await back.boundingBox())!.y).toBeCloseTo(59, 0);
});

test("uses the same compact attribution control on Nearby", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: "http://localhost:4173" });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await openApp(page);
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Enable location" }).click();

  const map = page.locator(".nearby-surface .nearby-map");
  const attribution = map.locator(".maplibregl-ctrl-attrib");
  const button = attribution.locator(".maplibregl-ctrl-attrib-button");
  await expect(button).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => attribution.evaluate((element) => getComputedStyle(element).margin)).toBe("6px");

  const [buttonBox, mapBox] = await Promise.all([button.boundingBox(), map.boundingBox()]);
  expect(buttonBox?.width).toBeCloseTo(24, 0);
  expect(buttonBox?.height).toBeCloseTo(24, 0);
  expect(mapBox!.x + mapBox!.width - (buttonBox!.x + buttonBox!.width)).toBeCloseTo(6, 0);
  expect(mapBox!.y + mapBox!.height - (buttonBox!.y + buttonBox!.height)).toBeCloseTo(6, 0);
  await expect.poll(() => attribution.evaluate((element) => getComputedStyle(element, "::before").width)).toBe("20px");

  await button.click();
  await expect(attribution.locator(".maplibregl-ctrl-attrib-inner")).toBeVisible();
});

test("Nearby fullscreen covers the viewport and keeps the existing map", { tag: ["@mobile-core", "@mobile-smoke"] }, async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["geolocation"], { origin: new URL(baseURL!).origin });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await openApp(page, "viola");
  await page.getByRole("navigation", { name: "Page navigation" }).getByRole("button", { name: "Nearby", exact: true }).click();
  await page.getByRole("button", { name: "Enable location" }).click();

  const panel = page.locator(".nearby-panel");
  const embeddedCanvas = panel.locator("canvas.maplibregl-canvas");
  await expect(embeddedCanvas).toBeVisible();
  const originalCanvas = await embeddedCanvas.elementHandle();
  await panel.getByRole("button", { name: "Expand map fullscreen" }).click();

  const fullscreen = page.getByRole("dialog", { name: "Map of nearby stops" });
  const canvas = fullscreen.locator("canvas.maplibregl-canvas");
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const dialog = el.closest('[role="dialog"]');
    return [x, y, width, height].map(Math.round).concat(
      Number(dialog?.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 42))),
    );
  })).toEqual([0, 0, 390, 844, 1]);
  expect(await canvas.evaluate((el, original) => el === original, originalCanvas)).toBe(true);

  await page.goBack();
  await expect(fullscreen).toHaveCount(0);
  await expect(embeddedCanvas).toBeVisible();
  expect(await embeddedCanvas.evaluate((el, original) => el === original, originalCanvas)).toBe(true);
  await expect(panel.getByRole("textbox", { name: "Search stops" })).toBeVisible();
});

test("keeps route stops and map in one vertical reading flow at desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 844 });
  await openApp(page);
  await page.locator(".card-main").first().click();

  const expandedActions = page.locator(".departure-card .expanded-actions");
  const routeStops = expandedActions.locator("> .route-stops");
  const mapSection = expandedActions.locator("> .map-preview");
  await expect(expandedActions).toHaveCSS("display", "flex");
  await expect(expandedActions).toHaveCSS("flex-direction", "column");
  await expect(routeStops).toBeVisible();
  await expect(mapSection).toBeVisible();
  await expect(routeStops.locator(".stop-list li").first()).toBeVisible();
});

test("Nearby map keeps the exact stop, both directions, and its fullscreen state", { tag: ["@mobile-core", "@mobile-smoke"] }, async ({ page, context, baseURL, browserName, isMobile }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["geolocation"], { origin: new URL(baseURL!).origin });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await openApp(page, "viola");

  const stops = [
    { id: 101, name: "Kampementsbacken", lat: 59.333, lon: 18.056, transport_modes: ["BUS"] },
    { id: 102, name: "Östhammarsgatan", lat: 59.333, lon: 18.066, transport_modes: ["BUS"] },
  ];
  await page.route("**/v1/sites*", (route) => route.fulfill({ json: stops }));
  let delayFirstStop = false;
  let delayNextResponse = false;
  let respondToFirstStop: () => void = () => {};
  const waitForFirstStop = new Promise<void>((resolve) => { respondToFirstStop = resolve; });
  await page.route("**/sites/*/departures**", async (route) => {
    const first = new URL(route.request().url()).pathname.includes("/101/");
    if (first && delayFirstStop && !delayNextResponse) {
      delayNextResponse = true;
      await waitForFirstStop;
    }
    const rows = first ? [["99", 1, "Gärdet", 7]] : [
      ["1", 1, "Frihamnen", 3], ["91", 1, "Hornstull", 5], ["1", 2, "Stora Essingen", 8], ["1", 1, "Pendeltåg", 11, "TRAIN"],
    ];
    await route.fulfill({ json: { departures: rows.map(([line, direction, destination, minutes, mode = "BUS"]) => ({
      line: { designation: line, transport_mode: mode },
      direction_code: direction, destination, display: `${minutes} min`,
      expected: new Date(Date.now() + Number(minutes) * 60_000).toISOString(),
    })) } }).catch(() => undefined); // A correctly cancelled request may already be gone.
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("navigation", { name: "Page navigation" }).getByRole("button", { name: "Nearby", exact: true }).click();
  await page.getByRole("button", { name: "Enable location" }).click();

  const panel = page.locator(".nearby-panel");
  await expect(panel.locator(".station-card")).toHaveCount(2);
  await expect(panel.locator(".station-card").first()).not.toContainText("Loading");
  await panel.getByRole("button", { name: "Expand map fullscreen" }).click();
  const map = page.getByRole("dialog", { name: "Map of nearby stops" });
  const drawer = map.getByRole("region", { name: "Departure panel" });
  const firstStop = map.locator(".nearby-stop-marker").and(map.getByRole("button", { name: "Kampementsbacken", exact: true }));
  const secondStop = map.locator(".nearby-stop-marker").and(map.getByRole("button", { name: "Östhammarsgatan", exact: true }));
  await expect(firstStop.locator("svg")).toHaveCount(1);
  delayFirstStop = true;
  try {
    await firstStop.click();
    await expect(drawer.getByRole("heading", { name: "Kampementsbacken", exact: true })).toBeVisible();
    await expect.poll(() => delayNextResponse).toBe(true);
    await secondStop.click();
    await expect(drawer.getByRole("heading", { name: "Östhammarsgatan", exact: true })).toBeVisible();
    await expect(secondStop).toHaveAttribute("aria-pressed", "true");
    await expect(map).toBeVisible();
    await expect(drawer.getByText("Frihamnen", { exact: true })).toBeVisible();
  } finally { respondToFirstStop(); }
  await expect(drawer.getByText("Gärdet", { exact: true })).toHaveCount(0);

  const busLine = drawer.getByRole("button", { name: "Line 1 · Buses", exact: true });
  const trainLine = drawer.getByRole("button", { name: "Line 1 · Trains", exact: true });
  await expect(busLine.locator("svg")).toHaveCount(1);
  await expect(trainLine.locator("svg")).toHaveCount(1);
  await busLine.click();
  await expect(drawer.getByText("Frihamnen", { exact: true })).toBeVisible();
  await expect(drawer.getByText("Stora Essingen", { exact: true })).toBeVisible();
  await expect(drawer.getByText("Hornstull", { exact: true })).toHaveCount(0);
  await expect(drawer.getByText("Pendeltåg", { exact: true })).toHaveCount(0);
  await trainLine.click();
  await expect(drawer.getByText("Pendeltåg", { exact: true })).toBeVisible();
  await expect(drawer.getByText("Frihamnen", { exact: true })).toHaveCount(0);
  await drawer.getByRole("button", { name: "All lines" }).click();
  await expect(drawer.getByText("Hornstull", { exact: true })).toBeVisible();

  await page.screenshot({ path: testInfo.outputPath("map-sheet.png") });
  const handle = drawer.locator(".grip");
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (isMobile && browserName === "chromium") {
    const input = await context.newCDPSession(page);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
      await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 25 * i }] });
    }
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await input.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 150, { steps: 6 });
    await page.mouse.up();
  }
  await expect(drawer).toHaveAttribute("data-snap", "full");
  await handle.click();
  await expect(drawer).toHaveAttribute("data-snap", "peek");
  await expect(map.locator("canvas")).toBeVisible();

  await map.getByRole("button", { name: "Minimize map" }).click();
  await expect(map).toHaveCount(0);
  await panel.getByRole("button", { name: "Expand map fullscreen" }).click();
  await expect(map).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(map).toHaveCount(0);
  await expect(panel.getByRole("textbox", { name: "Search stops" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Nearby full-screen map includes metro and train beyond the twelve closest bus stops", { tag: ["@mobile-core", "@mobile-smoke"] }, async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["geolocation"], { origin: new URL(baseURL!).origin });
  await context.setGeolocation({ latitude: 59.33, longitude: 18.06 });
  await openApp(page, "viola");
  const stops = [
    ...Array.from({ length: 12 }, (_, i) => ({
      id: 70000 + i, name: "Bus " + i, lat: 59.331 + i * .00002, lon: 18.059, transport_modes: ["BUS"],
    })),
    // Like production /sites, rail site rows deliberately omit mode metadata.
    { id: 9221, name: "Gärdet", lat: 59.333, lon: 18.058 },
    { id: 9117, name: "Odenplan", lat: 59.333, lon: 18.065 },
    { id: 9530, name: "Stockholms södra", lat: 59.333, lon: 18.067 },
  ];
  await page.route("**/v1/sites*", (route) => route.fulfill({ json: stops }));
  await page.getByRole("navigation", { name: "Page navigation" }).getByRole("button", { name: "Nearby", exact: true }).click();
  await page.getByRole("button", { name: "Enable location" }).click();
  const panel = page.locator(".nearby-panel");
  await expect(panel.locator(".station-card")).toHaveCount(12);
  await panel.getByRole("button", { name: "Expand map fullscreen" }).click();
  const map = page.getByRole("dialog", { name: "Map of nearby stops" });
  await expect(map.locator('[data-mode="metro"][aria-label="Gärdet"]')).toHaveText("T");
  await expect(map.locator('[data-mode="metro"][aria-label="Odenplan"] svg')).toHaveCount(1);
  await expect(map.locator('[data-mode="train"][aria-label="Stockholms södra"] svg')).toHaveCount(1);
});
