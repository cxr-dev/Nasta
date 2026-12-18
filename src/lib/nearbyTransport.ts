import { getTransportType } from './getTransportType';
import type { TransitDeparture, TransitStopSearchResult, TransportMode } from '../types/transit';

const mapPriority: TransportMode[] = ['metro', 'train', 'tram', 'boat', 'ferry', 'bus'];

/** Use a fixed mode order, not provider order, for multimodal station pins. */
export function primaryStopMode(modes: TransportMode[]): TransportMode | undefined {
  return mapPriority.find((mode) => modes.includes(mode));
}

/** Keep the closest stops and make room for nearby rail and boats in bus-dense areas. */
export function chooseMapStops(stops: TransitStopSearchResult[], limit: number): TransitStopSearchResult[] {
  const closest = stops.slice(0, Math.floor(limit / 2));
  const result = new Map(closest.map((stop) => [stop.id, stop]));
  for (const mode of mapPriority.slice(0, 4)) {
    const matching = stops.filter((stop) => stop.modes.includes(mode) || (mode === 'boat' && stop.modes.includes('ferry')));
    for (const stop of matching.slice(0, 5)) {
      if (result.size < limit) result.set(stop.id, stop);
    }
  }
  for (const stop of stops) {
    if (result.size >= limit) break;
    result.set(stop.id, stop);
  }
  // Preserve distance order for the drawer and other consumers.
  return [...result.values()].sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
}

export function departureFilterKey(departure: Pick<TransitDeparture, 'line' | 'transportMode'>): string {
  return JSON.stringify([getTransportType(departure.transportMode), departure.line]);
}
