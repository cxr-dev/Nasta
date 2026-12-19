import { test, expect } from "./support/mobileTest";
import { type Locator, type Page } from "@playwright/test";

let venueRequestCount = 0;
let eventRequestCount = 0;

async function openFeatureDiscovery(page: Page): Promise<Locator> {
  await page.getByRole("navigation", { name: "Page navigation" }).getByRole("button", { name: "Explore", exact: true }).click();
  const view = page.getByTestId("discover-page");
  await expect(view).toBeVisible({ timeout: 10000 });
  await view.getByRole("button", { name: /Choose area/i }).click();
  await view.getByRole("searchbox").fill("Lindarängsvägen");
  await view.getByRole("button", { name: "Lindarängsvägen", exact: true }).click();
  return view;
}

test.describe("Explore tab", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    const unavailable = testInfo.title.includes("Overpass is unavailable");
    venueRequestCount = 0;
    eventRequestCount = 0;
    const fixedNowIso = "2026-05-28T18:30:00+02:00";
    const fixedNow = new Date(fixedNowIso).valueOf();

    await page.emulateMedia({ reducedMotion: "reduce" });

    await page.addInitScript(({ nowIso, unavailable }) => {
      const fixedNow = new Date(nowIso).valueOf();
      const RealDate = Date;
      // @ts-ignore
      globalThis.Date = class extends RealDate {
        constructor(...args: any[]) {
          // @ts-ignore
          super(...(args.length ? args : [fixedNow]));
        }

        static now() {
          return fixedNow;
        }
      } as typeof Date;

      localStorage.setItem(
        "nasta_settings",
        JSON.stringify({
          refreshInterval: 30000,
          funMode: false,
          hasSwipedRoutes: false,
          showNotifications: false,
          theme: "system",
          language: "en",
          disruptionAlertsEnabled: true,
          disruptionSeverityThreshold: "warning",
          disruptionLanguage: "auto",
          enabledTransportTypes: ["bus", "train", "metro", "boat"],
          walkingEtaEnabled: true,
          afterworkVenuesEnabled: true,
          afterworkStartHour: 23,
          afterworkTypes: ["beer", "wine", "cocktail"],
          eventsEnabled: true,
        }),
      );

      localStorage.setItem(
        "nasta_routes",
        JSON.stringify([
          {
            id: "r1",
            name: "Route",
            segments: [
              {
                id: "s1",
                line: "76",
                lineName: "76",
                direction: {
                  code: 1,
                  destination: "Norra Hammarbyhamnen",
                  stopPointId: "",
                },
                fromStop: {
                  id: "f1",
                  name: "Lindarängsvägen",
                  siteId: "100",
                  coord: unavailable ? [59.347, 18.098] : [59.3293, 18.0686],
                },
                toStop: {
                  id: "t1",
                  name: "Norra Hammarbyhamnen",
                  siteId: "456",
                  coord: unavailable ? [59.347, 18.098] : [59.31, 18.07],
                },
                transportType: "bus",
              },
            ],
          },
        ]),
      );
    }, { nowIso: fixedNowIso, unavailable });

    await page.route("**/*.integration.sl.se/**", async (route) => {
      if (new URL(route.request().url()).pathname.endsWith("/stop-finder")) {
        await route.fulfill({status: 200, json: { locations: [{
          id: "9091001000000100", name: "Lindarängsvägen", type: "stop",
          coord: unavailable ? [59.347, 18.098] : [59.3293, 18.0686],
        }] }});
        return;
      }
      await route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
        contentType: "application/json",
        body: JSON.stringify({
          departures: [
            {
              line: { designation: "76", name: "76", transport_mode: "bus" },
              direction_code: 1,
              destination: "Norra Hammarbyhamnen",
              display: "5 min",
              expected: new Date(fixedNow + 5 * 60000).toISOString(),
            },
          ],
        }),
      });
    });

    await page.route("**/api.open-meteo.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          current: { weather_code: 0, temperature_2m: 15 },
          daily: { weather_code: [0], temperature_2m_max: [16], temperature_2m_min: [10] },
        }),
      });
    });

    await page.route("**/basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
      });
    });

    // Intercept the real Supabase function host used by `fetchNearbyVenues`
    await page.route(
      "**/izrgqxgsuhogrukisfrd.supabase.co/functions/v1/get-venues**",
      async (route) => {
        venueRequestCount += 1;
        await route.fulfill({
          status: 200,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "*",
          },
          contentType: "application/json",
          body: JSON.stringify({
            venues: [
              {
                id: "beer-1",
                name: "Tap Room",
                lat: 59.3294,
                lon: 18.069,
                openingHours: "16:00-01:00",
                priceLevel: 2,
              },
            ],
          }),
        });
      },
    );

    await page.route(/^https:\/\/overpass(?:-api\.de|\.private\.coffee)\//, async (route) => {
      if (!unavailable && new URL(route.request().url()).hostname === 'overpass.private.coffee') {
        await route.fulfill({
          json: { elements: [
            { id: 9201, lat: 59.3297, lon: 18.0701, tags: { name: "Quay Wine Bar", amenity: "bar", bar: "wine" } },
          ] },
          headers: { "Access-Control-Allow-Origin": "*" },
        });
        return;
      }
      if (unavailable) {
        await route.fulfill({ status: 503, body: "Unavailable", headers: { "Access-Control-Allow-Origin": "*" } });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
        contentType: "application/json",
        body: JSON.stringify({
          elements: [
            {
              id: 9001,
              lat: 59.3297,
              lon: 18.0701,
              tags: {
                name: "Wine & Dine",
                opening_hours: "17:00-00:00",
              },
            },
            {
              id: 9002,
              lat: 59.3294,
              lon: 18.069,
              tags: {
                name: "Tap Room",
                opening_hours: "16:00-01:00",
              },
            },
          ],
        }),
      });
    });

    await page.route("**/events-data.json**", async (route) => {
      eventRequestCount += 1;
      await route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: "event-1",
            name: "Jazz Night",
            startTime: new Date(fixedNow + 2 * 60 * 60 * 1000).toISOString(),
            location: {
              name: "Central Stockholm",
              lat: 59.33,
              lon: 18.07,
            },
            categories: [{ slug: "music", title: "Music" }],
          },
        ]),
      });
    });

    await page.goto("/Nasta/", { waitUntil: "domcontentloaded" });
    await page.addStyleTag({
      content: `*, *::before, *::after { transition: none !important; animation: none !important; }`,
    });
  });

  test("requests location only after the explicit button and opens the category near me", { tag: ["@mobile-core", "@mobile-smoke"] }, async ({ page }) => {
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
        getCurrentPosition(success: PositionCallback) {
          window.dispatchEvent(new Event("test:location-request"));
          success({ coords: {latitude: 59.3293, longitude: 18.0686, accuracy: 10}, timestamp: Date.now() } as GeolocationPosition);
        },
      } });
      window.addEventListener("test:location-request", () => document.body.setAttribute("data-location-requested", "true"));
    });
    await page.getByRole("navigation", { name: "Page navigation" }).getByRole("button", { name: "Explore", exact: true }).click();
    const view = page.getByTestId("discover-page");
    await view.getByRole("button", { name: "Beer bars", exact: true }).click();
    await expect(page.locator("body")).not.toHaveAttribute("data-location-requested", "true");
    await view.getByRole("button", { name: "Use my location", exact: true }).click();
    await expect(page.locator("body")).toHaveAttribute("data-location-requested", "true");
    await expect(view.getByRole("button", { name: /Near me/ })).toBeVisible();
    await expect(view.getByText("Tap Room", { exact: true })).toBeVisible();
    await expect(view.getByRole("button", { name: /Open in Maps.*Tap Room/i })).toBeVisible();
    await expect(view.getByText("Quay Wine Bar", { exact: true })).toHaveCount(0);
  });

  test("opens the Explore tab and shows venues even before the former afterwork hour", async ({
    page,
  }) => {
    const sheet = await openFeatureDiscovery(page);

    await expect(sheet.getByRole("button", { name: "All venues", exact: true })).toBeVisible();

    await expect(sheet.getByText("Tap Room", { exact: true })).toBeVisible({
      timeout: 10000,
    });
  });

  test("switches discovery tabs and displays their content", { tag: "@mobile-core" }, async ({
    page,
  }) => {
    const sheet = await openFeatureDiscovery(page);
    const afterworkTab = sheet.getByRole("button", { name: "All venues", exact: true });
    await expect(afterworkTab).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByText("Tap Room", { exact: true })).toBeVisible({ timeout: 10000 });

    const eventsTab = sheet.getByRole("button", { name: "Events", exact: true });
    await eventsTab.click();
    await expect(eventsTab).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByRole("heading", { name: "Jazz Night" })).toBeVisible({ timeout: 10000 });
  });

  test("loads a venue from the new provider with a fresh browser session", { tag: "@mobile-core" }, async ({ page }) => {
    const sheet = await openFeatureDiscovery(page);
    await sheet.getByRole("button", { name: "Wine bars", exact: true }).click();
    await expect(sheet.getByText("Quay Wine Bar", { exact: true })).toBeVisible();
  });

  test("shows real local wine and cocktail bars when Overpass is unavailable", { tag: ["@mobile-core", "@mobile-smoke"] }, async ({ page }) => {
    const sheet = await openFeatureDiscovery(page);
    await sheet.getByRole("button", { name: "Wine bars", exact: true }).click();
    await expect(sheet.getByText("Uva Vinbar", { exact: true })).toBeVisible({ timeout: 2500 });
    await expect(sheet.getByText("Stjärtilleriet", { exact: true })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Cocktail bars", exact: true }).click();
    await expect(sheet.getByText("Stjärtilleriet", { exact: true })).toBeVisible();
    await expect(sheet.getByText("Tap Room", { exact: true })).toHaveCount(0);
    await expect(sheet.locator(".error-card")).toHaveCount(0);
  });

  test("loads only the active discovery modes and retains the chosen area after returning", async ({ page }) => {
    const dock = page.getByRole("navigation", { name: "Page navigation" });
    await expect(page.getByTestId("segment-row").first()).toBeVisible({ timeout: 15000 });
    expect(venueRequestCount).toBe(0);
    expect(eventRequestCount).toBe(0);
    const sheet = await openFeatureDiscovery(page);
    await expect(sheet.getByText("Tap Room", { exact: true })).toBeVisible({ timeout: 10000 });
    const venueRequests = venueRequestCount;
    expect(venueRequests).toBeGreaterThan(0);
    expect(eventRequestCount).toBe(0);
    await dock.getByRole("button", { name: "Departures", exact: true }).click();
    await expect(sheet).not.toBeVisible();
    await dock.getByRole("button", { name: "Explore", exact: true }).click();
    await expect(sheet.getByText("Tap Room", { exact: true })).toBeVisible();
    expect(venueRequestCount).toBe(venueRequests);
  });

  test("renders a fixed local editorial event visual without an external image request", async ({ page }) => {
    const externalImageRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).hostname === 'images.unsplash.com') externalImageRequests.push(request.url());
    });
    const sheet = await openFeatureDiscovery(page);
    await sheet.getByRole("button", { name: "Events", exact: true }).click();
    const card = sheet.locator("article").filter({ hasText: "Jazz Night" });
    await expect(card).toBeVisible({ timeout: 10000 });

    const visual = card.locator(".event-visual");
    await expect(visual).toBeVisible();
    await expect(visual.locator("img")).toHaveCount(1);
    await expect(visual.locator("img")).toHaveAttribute('alt', '');
    await expect(visual.locator("img")).toHaveAttribute('src', /\/venue-mood\/event-concert-.*\.webp$/);
    await expect(visual.getByText('Editorial image')).toBeVisible();
    expect(externalImageRequests).toEqual([]);
    const bounds = await visual.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBe(80);
    expect(bounds!.height).toBe(80);
  });

  test("restores the fixed category fallback if a local editorial image fails", async ({ page }) => {
    await page.route('**/venue-mood/event-*', (route) => route.abort());
    const sheet = await openFeatureDiscovery(page);
    await sheet.getByRole("button", { name: "Events", exact: true }).click();
    const card = sheet.locator("article").filter({ hasText: "Jazz Night" });
    await expect(card).toBeVisible({ timeout: 10000 });
    const visual = card.locator('.event-visual');
    await expect(visual.locator('.event-category-tile')).toBeVisible();
    const bounds = await visual.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBe(80);
    expect(bounds!.height).toBe(80);
  });
});
