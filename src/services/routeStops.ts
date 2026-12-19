import type { DepartureRoute } from "./departureRoute";
import { persistentCache } from "./persistentCache";
import { searchSites } from "./slApi";

export const STOP_FINDER_URL = "https://journeyplanner.integration.sl.se/v2/stop-finder";
const TRIP_URL = "https://journeyplanner.integration.sl.se/v2/trips";

const CACHE_PREFIX = "route-stops:v3";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface CachedStops {
  stops: string[];
  ts: number;
}

const memoryCache = new Map<string, CachedStops>();
const inFlight = new Map<string, Promise<string[] | null>>();

export interface StopFinderLocation {
  id: string;
  name: string;
  disassembledName: string;
  type: string;
  coord?: [number, number];
  isBest?: boolean;
}

export interface TripStop {
  id?: string;
  name?: string;
  disassembledName?: string;
  type?: string;
  coord?: [number, number];
  parent?: TripStop;
  properties?: { stopId?: string };
}

export interface TripLeg {
  coords?: Array<[number, number]>;
  stopSequence?: TripStop[];
  origin?: TripStop;
  destination?: TripStop;
  directionCode?: number | string;
  direction_code?: number | string;
  transportation?: {
    disassembledName?: string;
    name?: string;
    directionCode?: number | string;
    direction_code?: number | string;
    destination?: TripStop;
  };
}

interface TripJourney {
  legs?: TripLeg[];
}

interface TripData {
  journeys?: TripJourney[];
}

/**
 * Resolve destination name (e.g. "Ropsten") to a global stop ID via Stop Finder.
 */
async function resolveStopGlobalId(
  stopName: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const url = `${STOP_FINDER_URL}?name_sf=${encodeURIComponent(stopName)}&any_obj_filter_sf=2&type_sf=any`;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const data = await response.json();
    const locations: StopFinderLocation[] = Array.isArray(data.locations) ? data.locations : [];
    const exact = locations.find((loc) =>
      loc.type === "stop" && (loc.name === stopName || loc.disassembledName === stopName),
    );
    if (exact) return exact.id;
    // Fallback: any stop result
    const anyStop = locations.find((loc) => loc.type === "stop");
    return anyStop?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch stop sequence from Trip API for a given origin → destination pair.
 * Returns intermediate stop names (excluding origin and destination).
 */
export function legMatchesLine(
  leg: NonNullable<TripJourney["legs"]>[number],
  line: string,
): boolean {
  const wanted = line.trim();
  if (!wanted) return false;
  const id = (leg.transportation?.disassembledName ?? "").trim();
  const name = leg.transportation?.name ?? "";
  if (id === wanted || name === wanted) return true;
  const numeric = name.match(/(\d+)/);
  return numeric?.[1] === wanted;
}

function findLineLeg(
  journeys: TripJourney[],
  line: string,
  requireGeometry = false,
): NonNullable<TripJourney["legs"]>[number] | null {
  for (const journey of journeys) {
    for (const leg of journey.legs ?? []) {
      if (legMatchesLine(leg, line) && Array.isArray(leg.stopSequence) &&
        (!requireGeometry || (Array.isArray(leg.coords) && leg.coords.length > 1))) return leg;
    }
  }
  return null;
}

function intermediateStopNames(
  stopSequence: NonNullable<NonNullable<TripJourney["legs"]>[number]["stopSequence"]>,
): string[] {
  return stopSequence
    .slice(1, -1)
    .map((s) => s.parent?.disassembledName || s.name || "")
    .filter(Boolean);
}

export async function fetchTripJourneys(
  originGlobalId: string,
  destGlobalId: string,
  extraQuery: string,
  signal?: AbortSignal,
  includeGeometry = false,
): Promise<TripJourney[]> {
  const url = `${TRIP_URL}?type_origin=any&type_destination=any&name_origin=${encodeURIComponent(originGlobalId)}&name_destination=${encodeURIComponent(destGlobalId)}&calc_number_of_trips=3${extraQuery}${includeGeometry ? "&gen_c=true" : ""}`;
  const response = await fetch(url, { signal });
  if (!response.ok) return [];
  const data: TripData = await response.json();
  return Array.isArray(data.journeys) ? data.journeys : [];
}

async function fetchStopSequenceFromTrip(
  originGlobalId: string,
  destGlobalId: string,
  line: string,
  directionCode: number,
  signal?: AbortSignal,
): Promise<string[] | null> {
  try {
    // The trip planner ignores `line` / `direction` query params and returns the
    // fastest journey (often metro). Ask for a direct trip first, then fall back
    // to any journey and pick the leg that actually matches the requested line.
    let journeys = await fetchTripJourneys(originGlobalId, destGlobalId, "&max_changes=0", signal);
    let matched = findLineLeg(journeys, line);
    if (!matched) {
      journeys = await fetchTripJourneys(originGlobalId, destGlobalId, "", signal);
      matched = findLineLeg(journeys, line);
    }
    if (!matched?.stopSequence) return null;
    return intermediateStopNames(matched.stopSequence);
  } catch {
    return null;
  }
}

async function getCached(key: string): Promise<string[] | null> {
  const memory = memoryCache.get(key);
  if (memory) {
    if (Date.now() - memory.ts < CACHE_TTL_MS) return memory.stops;
    memoryCache.delete(key);
  }

  const data = await persistentCache.get(`${CACHE_PREFIX}:${key}`);
  const d = data as CachedStops | null;
  if (d && Array.isArray(d.stops) && Date.now() - d.ts < CACHE_TTL_MS) {
    memoryCache.set(key, d);
    return d.stops;
  }
  return null;
}

async function setCache(key: string, stops: string[]): Promise<void> {
  const data = { stops, ts: Date.now() };
  memoryCache.set(key, data);
  await persistentCache.set(
    `${CACHE_PREFIX}:${key}`,
    data,
    CACHE_TTL_MS,
  );
}

function cacheKey(originSiteId: string, line: string, directionCode: number): string {
  return `${originSiteId}|${line}|${directionCode}`;
}

/**
 * Resolve intermediate stop names for a route direction.
 *
 * Makes up to 2 API calls on first access (Stop Finder + Trip), then caches
 * by `{originSiteId}|{line}|{directionCode}` for 1 hour.
 *
 * Returns null on failure. An empty array is a valid direct route with no
 * intermediate stops and is cached so repeated expansions stay instant.
 */
export async function resolveStopSequence(
  originSiteId: string,
  destinationName: string,
  line: string,
  directionCode: number,
  signal?: AbortSignal,
): Promise<string[] | null> {
  if (signal?.aborted) return null;

  const key = cacheKey(originSiteId, line, directionCode);

  const cached = await getCached(key);
  if (cached) return cached;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = (async (): Promise<string[] | null> => {
    const destGlobalId = await resolveStopGlobalId(destinationName, signal);
    if (!destGlobalId) return null;

    const originGlobalId = `9091001000${originSiteId}`;
    const stops = await fetchStopSequenceFromTrip(originGlobalId, destGlobalId, line, directionCode, signal);

    if (stops !== null) {
      await setCache(key, stops);
    }

    return stops;
  })();

  inFlight.set(key, request);
  request.finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  }).catch(() => {
    // The original request result is still delivered to its caller.
  });

  return request;
}

/** Clear process-local state between isolated consumers or tests. */
export function clearRouteStopsCache(): void {
  memoryCache.clear();
  inFlight.clear();
  coordCache.clear();
  coordInFlight.clear();
  routeGeometryCache.clear();
  departureRouteCache.clear();
}

// ─── Stop coordinates (for the route preview map) ────────────────

const coordCache = new Map<string, [number, number] | null>();
const coordInFlight = new Map<string, Promise<[number, number] | null>>();

/** Resolve a single stop name to [lat, lon] via Stop Finder, cached in memory. */
export function resolveStopCoord(name: string): Promise<[number, number] | null> {
  const cached = coordCache.get(name);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = coordInFlight.get(name);
  if (pending) return pending;

  const request = (async (): Promise<[number, number] | null> => {
    try {
      const sites = await searchSites(name);
      if (sites.length === 0) return null;
      // Prefer an exact name match, then any result with coordinates.
      const byName = sites.find((s) => s.name === name);
      const pick = byName ?? sites[0];
      if (pick?.lat == null || pick?.lon == null) return null;
      return [pick.lat, pick.lon];
    } catch {
      return null;
    }
  })();

  coordInFlight.set(name, request);
  request
    .then((coord) => coordCache.set(name, coord))
    .finally(() => {
      if (coordInFlight.get(name) === request) coordInFlight.delete(name);
    });

  return request;
}

export interface RoutePoint {
  name: string;
  coord: [number, number] | null;
}

/**
 * Resolve the full ordered stop sequence (origin → intermediate stops →
 * destination) with coordinates, for rendering the route on a map.
 * Returns an empty array when the sequence cannot be resolved.
 */
export async function resolveRoutePoints(
  originSiteId: string,
  originName: string,
  destinationName: string,
  line: string,
  directionCode: number,
  signal?: AbortSignal,
): Promise<RoutePoint[]> {
  const intermediates = await resolveStopSequence(
    originSiteId,
    destinationName,
    line,
    directionCode,
    signal,
  );
  if (intermediates === null) return [];

  const names = [originName, ...intermediates, destinationName];
  const coords = await Promise.all(names.map((n) => resolveStopCoord(n)));
  return names.map((name, i) => ({ name, coord: coords[i] }));
}

export const ROUTE_GEOMETRY_TTL_MS = 60 * 60 * 1000;
export const departureRouteCache = new Map<string, { route: DepartureRoute; ts: number }>();
const routeGeometryCache = new Map<string, { coords: [number, number][] | null; ts: number }>();

/** Resolve the selected line's real SL trip geometry, if the journey planner provides it. */
export async function resolveRouteGeometry(
  originName: string,
  destinationName: string,
  line: string,
  signal?: AbortSignal,
): Promise<[number, number][] | null> {
  if (signal?.aborted) return null;
  const key = `${originName.toLocaleLowerCase()}|${line}|${destinationName.toLocaleLowerCase()}`;
  const cached = routeGeometryCache.get(key);
  if (cached !== undefined) {
    if (Date.now() - cached.ts < ROUTE_GEOMETRY_TTL_MS) return cached.coords;
    routeGeometryCache.delete(key);
  }

  try {
    const [originId, destinationId] = await Promise.all([
      resolveStopGlobalId(originName, signal),
      resolveStopGlobalId(destinationName, signal),
    ]);
    if (!originId || !destinationId || signal?.aborted) return null;
    let journeys = await fetchTripJourneys(originId, destinationId, "&max_changes=0", signal, true);
    let match = findLineLeg(journeys, line, true);
    if (!match) {
      journeys = await fetchTripJourneys(originId, destinationId, "", signal, true);
      match = findLineLeg(journeys, line, true);
    }
    const coords = match?.coords?.filter((point): point is [number, number] =>
      Array.isArray(point) && point.length >= 2 &&
      Number.isFinite(point[0]) && Math.abs(point[0]) <= 90 &&
      Number.isFinite(point[1]) && Math.abs(point[1]) <= 180,
    ) ?? [];
    if (coords.length < 2) {
      if (!signal?.aborted) routeGeometryCache.set(key, { coords: null, ts: Date.now() });
      return null;
    }
    routeGeometryCache.set(key, { coords, ts: Date.now() });
    return coords;
  } catch {
    return null;
  }
}

/** Clear only the coordinate cache (keeps stop-sequence cache warm). */
export function clearRouteCoordCache(): void {
  coordCache.clear();
  coordInFlight.clear();
}
