import {
  departureRouteCache, fetchTripJourneys, legMatchesLine, ROUTE_GEOMETRY_TTL_MS,
  STOP_FINDER_URL, type RoutePoint, type StopFinderLocation, type TripLeg, type TripStop,
} from './routeStops';

export interface DepartureRoute {
  points: RoutePoint[];
  geometry: [number, number][];
  kind: "geometry" | "stops-only" | "unavailable";
}

function canonicalStopName(name?: string): string {
  return (name ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sv-SE");
}

function hasStopName(stop: TripStop | undefined, wanted: string): boolean {
  if (!stop) return false;
  const names = [stop.parent?.disassembledName, stop.parent?.name, stop.disassembledName, stop.name];
  return names.some((name) => name?.split(",").some((part) => canonicalStopName(part) === wanted));
}

function numericSiteGid(id: string): string | null {
  const local = id.replace(/^sl:/i, "");
  if (/^9091001\d{9}$/.test(local)) return local;
  // Planner Site GIDs end in the six-digit zero-padded local Transport API ID.
  return /^\d{1,6}$/.test(local) ? "9091001000" + local.padStart(6, "0") : null;
}

function validCoord(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    Math.abs(value[0]) <= 90 && Math.abs(value[1]) <= 180;
}

function stopCoord(stop?: TripStop): [number, number] | null {
  if (validCoord(stop?.coord)) return stop.coord;
  return validCoord(stop?.parent?.coord) ? stop.parent.coord : null;
}

function stopDistanceMeters(left: [number, number], right: [number, number]): number {
  return Math.hypot((left[0] - right[0]) * 111_200,
    (left[1] - right[1]) * 111_200 * Math.cos(left[0] * Math.PI / 180));
}

function nearEnough(left: [number, number] | null, right: [number, number] | null): boolean {
  // Stop Finder may give the interchange centroid, while the leg uses a platform.
  return !left || !right || stopDistanceMeters(left, right) <= 900;
}

// Allow stop/platform coordinates to be offset from the line (e.g. at a large
// interchange), but never accept a shape that skips intermediate stops.
const STOP_SHAPE_TOLERANCE_METERS = 90;

function followsStops(coordinates: [number, number][], points: RoutePoint[]): boolean {
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  const start = points[0].coord;
  const end = points[points.length - 1].coord;
  const close = (a: [number, number] | null, b: [number, number] | null) =>
    !a || !b || stopDistanceMeters(a, b) <= STOP_SHAPE_TOLERANCE_METERS;
  if (!close(start, first) || !close(end, last)) return false;
  if (start && end && stopDistanceMeters(start, first) > stopDistanceMeters(start, last) &&
      stopDistanceMeters(end, last) > stopDistanceMeters(end, first)) return false;

  // Walk the polyline in travel order, looking for the first intersection of
  // each stop's tolerance circle with the current or any remaining segment.
  // Use degrees as local planar units, scaling longitude at the stop latitude.
  const radius = STOP_SHAPE_TOLERANCE_METERS / 111_200;
  let segment = 0, progress = 0;
  stops: for (const { coord } of points.slice(1, -1)) {
    if (!coord) continue;
    const scale = Math.cos(coord[0] * Math.PI / 180);
    for (; segment < coordinates.length - 1; segment += 1, progress = 0) {
      const [lat, lon] = coordinates[segment];
      const next = coordinates[segment + 1];
      const x = lat - coord[0], y = (lon - coord[1]) * scale;
      const dx = next[0] - lat, dy = (next[1] - lon) * scale;
      const length = dx * dx + dy * dy;
      if (!length) continue;
      const dot = x * dx + y * dy;
      const discriminant = dot * dot - length * (x * x + y * y - radius * radius);
      if (discriminant < 0) continue;
      const span = Math.sqrt(discriminant);
      const entry = Math.max(progress, (-dot - span) / length);
      if (entry > Math.min(1, (-dot + span) / length)) continue;
      progress = entry;
      continue stops;
    }
    return false;
  }
  return true;
}

function sameStopSequence(left: RoutePoint[], right: RoutePoint[]): boolean {
  return left.length === right.length && left.every((stop, i) => {
    const other = right[i];
    return stop.name === other.name && (!stop.coord || !other.coord ||
      stopDistanceMeters(stop.coord, other.coord) <= STOP_SHAPE_TOLERANCE_METERS);
  });
}

async function findPlannerStops(name: string, signal?: AbortSignal): Promise<StopFinderLocation[]> {
  const url = STOP_FINDER_URL + "?name_sf=" + encodeURIComponent(name) + "&any_obj_filter_sf=2&type_sf=any";
  const response = await fetch(url, { signal });
  if (!response.ok) return [];
  const json = await response.json();
  const wanted = canonicalStopName(name);
  const candidates = (Array.isArray(json?.locations) ? json.locations as StopFinderLocation[] : [])
    .filter((site) => site?.type === "stop" && typeof site.id === "string" && numericSiteGid(site.id));
  const exact = candidates.filter(site => canonicalStopName(site.disassembledName || site.name) === wanted);
  const best = exact.filter(site => site.isBest);
  const primary = best.length === 1 ? best[0] : exact.length === 1 ? exact[0] : null;
  if (!primary) return [];
  // SL can group bus and rail under a headsign, while the actual terminal
  // is a qualified site nearby, e.g. Stora Essingen (Essingetorget).
  const qualified = candidates.filter(site => {
    const label = canonicalStopName(site.disassembledName || site.name);
    return label.startsWith(wanted + " (") && label.endsWith(")");
  });
  return [...new Map([primary, ...qualified].map(site => [site.id, site])).values()].slice(0, 3);
}

function matchDepartureLeg(
  leg: TripLeg,
  origin: { name: string; coord: [number, number] | null },
  destination: string,
  destinationCoord: [number, number] | null,
  line: string,
  directionCode: number,
): DepartureRoute | null {
  const officialLine = leg.transportation?.disassembledName?.trim();
  if (officialLine ? officialLine !== line : !legMatchesLine(leg, line)) return null;
  const direction = leg.directionCode ?? leg.direction_code ?? leg.transportation?.directionCode ?? leg.transportation?.direction_code;
  if (direction != null && directionCode > 0 && Number(direction) !== directionCode) return null;
  const sequence = leg.stopSequence;
  if (!Array.isArray(sequence) || sequence.length < 2) return null;
  const first = sequence[0];
  const last = sequence[sequence.length - 1];
  const originName = canonicalStopName(origin.name);
  const destinationName = canonicalStopName(destination);
  if (!hasStopName(first, originName) || (leg.origin?.name && !hasStopName(leg.origin, originName))) return null;
  const lastName = last?.parent?.disassembledName || last?.parent?.name || last?.disassembledName || last?.name || '';
  if (!lastName || (leg.destination?.name && !hasStopName(leg.destination, canonicalStopName(lastName)))) return null;

  // A vehicle's headsign can differ from the physical boarding/alighting stop
  // name. E.g. bus 2 towards Sofia terminates at the stop named Barnängen.
  if (!hasStopName(last, destinationName)) {
    const headsign = leg.transportation?.destination;
    const terminalId = last?.parent?.properties?.stopId ?? last?.properties?.stopId;
    if (!hasStopName(headsign, destinationName) || !headsign?.id || headsign.id !== terminalId) return null;
  }

  const start = stopCoord(first) ?? stopCoord(leg.origin);
  const end = stopCoord(last) ?? stopCoord(leg.destination);
  if (!nearEnough(origin.coord, start) || !nearEnough(destinationCoord, end)) return null;

  const points = sequence.map((stop, index): RoutePoint => ({
    name: index === 0 ? origin.name : index === sequence.length - 1 ? lastName :
      stop?.parent?.disassembledName || stop?.parent?.name || (stop?.type !== "platform" ? stop?.disassembledName : undefined) || stop?.name || "",
    coord: index === 0 ? start ?? origin.coord : index === sequence.length - 1 ? end ?? destinationCoord : stopCoord(stop),
  }));
  if (points.some((point) => !point.name.trim())) return null;

  const coords = leg.coords;
  const geometry = Array.isArray(coords) && coords.length >= 2 && coords.every(validCoord) &&
    coords.some(([lat, lon]) => lat !== coords[0][0] || lon !== coords[0][1]) &&
    followsStops(coords, points)
    ? coords : [];
  return { points, geometry, kind: geometry.length ? "geometry" : "stops-only" };
}

/**
 * Resolves the order and geometry from a single verified leg, not by joining
 * unrelated plans or looking up ambiguous intermediate stop names.
 */
export async function resolveDepartureRoute(
  origin: { id: string; name: string; coord: [number, number] | null },
  destination: string,
  line: string,
  directionCode: number,
  signal?: AbortSignal,
): Promise<DepartureRoute> {
  const unavailable: DepartureRoute = { points: [], geometry: [], kind: "unavailable" };
  const wantedLine = line.trim();
  if (signal?.aborted || !origin.name.trim() || !destination.trim() || !wantedLine ||
    canonicalStopName(origin.name) === canonicalStopName(destination)) return unavailable;

  const originGid = numericSiteGid(origin.id);
  // This resolver is SL-only. Do not silently substitute an SL stop for another provider.
  if (!originGid && origin.id.includes(":") && !origin.id.startsWith("sl:")) return unavailable;
  const key = JSON.stringify([originGid ?? origin.id, canonicalStopName(origin.name), origin.coord,
    canonicalStopName(destination), wantedLine, directionCode]);
  const cached = departureRouteCache.get(key);
  if (cached && Date.now() - cached.ts < ROUTE_GEOMETRY_TTL_MS) return cached.route;
  if (cached) departureRouteCache.delete(key);

  let stopsOnly: DepartureRoute | null = null;
  try {
    const [destinationSites, originSites] = await Promise.all([
      findPlannerStops(destination, signal),
      originGid ? [] : findPlannerStops(origin.name, signal),
    ]);
    const originSite = originSites[0];
    const startId = originGid ?? numericSiteGid(originSite?.id ?? "");
    if (signal?.aborted || !startId) return unavailable;
    const source = { name: origin.name, coord: validCoord(origin.coord) ? origin.coord : stopCoord(originSite) };
    for (const query of ["&max_changes=0", ""]) {
      for (const destinationSite of destinationSites) {
        const endId = numericSiteGid(destinationSite.id);
        if (!endId || startId === endId) continue;
        const journeys = await fetchTripJourneys(startId, endId, query, signal, true);
        if (signal?.aborted) return unavailable;
        const destinationCoord = stopCoord(destinationSite);
        for (const journey of journeys) {
          for (const leg of Array.isArray(journey?.legs) ? journey.legs : []) {
            if (!leg) continue;
            const route = matchDepartureLeg(leg, source, destination, destinationCoord, wantedLine, directionCode);
            if (!route || (stopsOnly && !sameStopSequence(stopsOnly.points, route.points))) continue;
            if (route.kind === "geometry") {
              departureRouteCache.set(key, { route, ts: Date.now() });
              return route;
            }
            stopsOnly ??= route;
          }
        }
      }
    }
  } catch {
    // Network failures and cancellation leave the dedicated trip view usable.
  }
  // Do not cache an incomplete shape for an hour. A later selection or retry
  // can recover the verified path once the planner returns it.
  return signal?.aborted ? unavailable : stopsOnly ?? unavailable;
}
