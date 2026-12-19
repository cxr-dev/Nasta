import { beforeEach, describe, expect, it, vi } from "vitest";

async function loadVenueService() {
  const mod = await import("./venueService");
  return mod.fetchNearbyVenues;
}

describe("venueService", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
    localStorage.clear();
    // Clear persistentCache (IndexedDB survives vi.resetModules with fake-indexeddb)
    const { persistentCache } = await import("./persistentCache");
    const keys = await persistentCache.getAllKeys();
    for (const k of keys) await persistentCache.remove(k);
  });

  it("merges Overpass metadata with Supabase pricing for matching venues", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("supabase")) {
        return new Response(
          JSON.stringify({
            venues: [
              {
                id: "b1",
                name: "Beer Bar",
                lat: 59.33,
                lon: 18.06,
                openingHours: "11:00-23:00",
                priceLevel: 2,
                beer_price: 45,
                beer_name: "Session IPA",
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          elements: [
            {
              id: 1,
              lat: 59.33005,
              lon: 18.06005,
              tags: {
                name: "Beer Bar",
                opening_hours: "12:00-01:00",
                outdoor_seating: "yes",
              },
            },
            {
              id: 2,
              lat: 59.331,
              lon: 18.061,
              tags: { name: "Cocktail Club", opening_hours: "18:00-02:00" },
            },
          ],
        }),
        { status: 200 },
      );
    });

    vi.stubGlobal("fetch", fetchMock as any);
    const fetchNearbyVenues = await loadVenueService();

    const venues = await fetchNearbyVenues(59.33, 18.06, 2000, [
      "beer",
      "cocktail",
    ]);

    expect(venues).toHaveLength(2);
    expect(venues.map((v) => v.name).sort()).toEqual([
      "Beer Bar",
      "Cocktail Club",
    ]);

    const beerBar = venues.find((v) => v.name === "Beer Bar")!;
    expect(beerBar.source).toBe("overpass");
    expect(beerBar.lat).toBe(59.33005);
    expect(beerBar.lon).toBe(18.06005);
    expect(beerBar.openingHours).toBe("12:00-01:00");
    expect(beerBar.hasOutdoorSeating).toBe(true);
    expect(beerBar.rawPrice).toBe(45);
    expect(beerBar.drinkName).toBe("Session IPA");

    const cocktailClub = venues.find((v) => v.name === "Cocktail Club")!;
    expect(cocktailClub.source).toBe("overpass");
    expect(cocktailClub.lat).toBe(59.331);
    expect(cocktailClub.lon).toBe(18.061);
  });

  it("filters non-matching venues and sorts matching ones by relevance", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).not.toContain("supabase");

      return new Response(
        JSON.stringify({
          elements: [
            {
              id: 1,
              lat: 60.00,
              lon: 16.00,
              tags: {
                name: "Wine Palace",
                bar: "wine",
              },
            },
            {
              id: 2,
              lat: 60.0002,
              lon: 16.0002,
              tags: {
                name: "Natural Wine Lounge",
                opening_hours: "12:00-01:00",
                outdoor_seating: "yes",
              },
            },
            {
              id: 3,
              lat: 60.0004,
              lon: 16.0004,
              tags: {
                name: "Cocktail Club",
                cocktail: "yes",
              },
            },
            {
              id: 4,
              lat: 60.0006,
              lon: 16.0006,
              tags: {
                name: "Generic Bar",
                amenity: "bar",
              },
            },
            {
              id: 5,
              lat: 60.0008,
              lon: 16.0008,
              tags: {
                name: "Irish Pub",
                amenity: "pub",
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    vi.stubGlobal("fetch", fetchMock as any);
    const fetchNearbyVenues = await loadVenueService();

    const venues = await fetchNearbyVenues(60.00, 16.00, 2000, ["wine"]);

    expect(venues.map((venue) => venue.name)).toEqual([
      "Natural Wine Lounge",
      "Wine Palace",
    ]);
    expect(venues).toHaveLength(2);
  });

  it("shows nearby verified beer bars when both providers are unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    const fetchNearbyVenues = await loadVenueService();
    const venues = await fetchNearbyVenues(59.3308, 18.0596, 1200, ["beer"]);
    expect(venues.map(venue => venue.name)).toContain("Man in the Moon");
    expect(venues.every(venue => venue._classified === "beer" && venue.distance! <= 1200)).toBe(true);
    expect(venues.every(venue => venue.source === "stockholm-guide")).toBe(true);
  });

  it("reuses the in-memory cache for repeated calls with the same inputs", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          elements: [
            {
              id: 1,
              lat: 59.33,
              lon: 18.06,
              tags: {
                name: "Wine Palace",
                bar: "wine",
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    vi.stubGlobal("fetch", fetchMock as any);
    const fetchNearbyVenues = await loadVenueService();

    const first = await fetchNearbyVenues(59.33, 18.06, 2000, ["wine"]);
    const second = await fetchNearbyVenues(59.33, 18.06, 2000, ["wine"]);

    expect(first).toEqual(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("wine and cocktail resilience", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    vi.resetModules();
    localStorage.clear();
    const { persistentCache } = await import("./persistentCache");
    for (const key of await persistentCache.getAllKeys()) await persistentCache.remove(key);
  });

  it("uses nearby Stockholm guide results when Overpass returns 503", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));
    const fetchNearbyVenues = await loadVenueService();
    // Gärdet station, not an individual user's position.
    const venues = await fetchNearbyVenues(59.347, 18.098, 3000, ["wine", "cocktail"]);
    expect(venues.some(v => v.name === "Uva Vinbar" && v.isSpecificWine)).toBe(true);
    expect(venues.some(v => v.name === "Stjärtilleriet" && v.isSpecificCocktail)).toBe(true);
    expect(venues.every(v => v.distance! <= 3000)).toBe(true);
  });

  it("does not mistake a 200 with a runtime error for an empty success or cache the error", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ elements: [], remark: "runtime error: timed out" }))
      .mockResolvedValueOnce(new Response("", { status: 502 }))
      .mockResolvedValueOnce(Response.json({ elements: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const fetchNearbyVenues = await loadVenueService();
    await expect(fetchNearbyVenues(60, 16, 3000, ["wine", "cocktail"])).rejects.toThrow("venue query failed");
    await expect(fetchNearbyVenues(60, 16, 3000, ["wine", "cocktail"])).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toMatch(/^https:\/\/overpass\.private\.coffee\/api\/interpreter\?/);
    expect(fetchMock.mock.calls[1][0]).toMatch(/^https:\/\/overpass-api.de\//);
  });

  it("queries a cold station without guide data and falls back on a primary failure", async () => {
    localStorage.setItem("nasta_venues_v3:60-16-3000-cocktail,wine", JSON.stringify({
      expires: Date.now() + 50000, value: [],
    }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("<html>Unavailable</html>"))
      .mockResolvedValueOnce(Response.json({ elements: [
        { type: "node", id: 725, lat: 60, lon: 16, tags: { name: "Live wine bar", amenity: "bar", bar: "wine" } },
      ] }));
    vi.stubGlobal("fetch", fetchMock);
    const fetchNearbyVenues = await loadVenueService();
    const venues = await fetchNearbyVenues(60, 16, 3000, ["wine", "cocktail"]);
    expect(venues.map(v => [v.name, v.source])).toEqual([["Live wine bar", "overpass"]]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not treat an outdated API mirror as fresher than the regional index", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({
      osm3s: { timestamp_osm_base: "2020-01-01T00:00:00Z" }, elements: [],
    })).mockResolvedValueOnce(new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const fetchNearbyVenues = await loadVenueService();
    const venues = await fetchNearbyVenues(59.332938, 17.980624, 3000, ["wine", "cocktail"]);
    expect(venues.some(v => v.name === "Kungsholmens Vinbar" && v.source === "osm-stockholm-index")).toBe(true);
    expect(venues.some(v => v.source === "stockholm-guide")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not start a fallback after the user leaves the station", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort();
      return new Response("", { status: 503 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const fetchNearbyVenues = await loadVenueService();
    await expect(fetchNearbyVenues(60, 16, 3000, ["wine", "cocktail"], controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("requests a bounded area and classifies explicit OSM tags without matching generic beer bars", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ elements: [
      { type: "node", id: 1, lat: 60, lon: 16, tags: { name: "Sax", amenity: "bar", bar: "wine" } },
      { type: "way", id: 1, center: { lat: 60, lon: 16.001 }, tags: { name: "Oktan", amenity: "bar", "drink:cocktail": "yes" } },
      { type: "node", id: 2, lat: 60, lon: 16.001, tags: { name: "Common Bar", amenity: "bar" } },
      { type: "node", id: 3, lat: 60, lon: 16.001, tags: { name: "Plain restaurant", amenity: "restaurant", "drink:wine": "yes" } },
      { type: "node", id: 4, lat: 60.04, lon: 16, tags: { name: "Far", amenity: "bar", bar: "wine" } },
    ] }));
    vi.stubGlobal("fetch", fetchMock);
    const fetchNearbyVenues = await loadVenueService();
    const venues = await fetchNearbyVenues(60, 16, 3000, ["wine", "cocktail"]);
    expect(venues.map(v => v.id).sort()).toEqual(["osm-node-1", "osm-way-1"]);
    expect(venues.find(v => v.name === "Sax")?.isSpecificWine).toBe(true);
    expect(venues.find(v => v.name === "Oktan")?.isSpecificCocktail).toBe(true);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.hostname).toBe("overpass.private.coffee");
    expect(url.searchParams.get("data")).toContain("[timeout:5]");
    expect(url.searchParams.get("data")).not.toContain("around:");
  });
});
