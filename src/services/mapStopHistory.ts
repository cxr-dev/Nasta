import type { TransitStopSearchResult, TransportMode } from '../types/transit';

export const MAP_STOP_HISTORY_KEY = 'nasta_map_stop_history';
const LIMIT = 8;
const MODES = new Set<TransportMode>(['bus', 'metro', 'train', 'tram', 'boat', 'ferry']);

export type MapStopHistory = { favorites: TransitStopSearchResult[]; recent: TransitStopSearchResult[] };

export function readMapStopHistory(): MapStopHistory {
  try {
    const data = JSON.parse(localStorage.getItem(MAP_STOP_HISTORY_KEY) ?? '{}');
    const parse = (value: unknown): TransitStopSearchResult[] => Array.isArray(value)
      ? value.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string'
        && Array.isArray(item.modes) && item.modes.every((mode: TransportMode) => MODES.has(mode)))
      : [];
    return { favorites: parse(data.favorites), recent: parse(data.recent).slice(0, LIMIT) };
  } catch { return { favorites: [], recent: [] }; }
}

function storeStop(stop: TransitStopSearchResult): TransitStopSearchResult {
  // Save the public stop identity and coordinates, never a rider's position or distance.
  return {
    id: stop.id, name: stop.name, coord: stop.coord, modes: stop.modes,
    locality: stop.locality, locationType: stop.locationType, relevance: 0,
  };
}

export function recordMapStop(stops: TransitStopSearchResult[], stop: TransitStopSearchResult) {
  return [storeStop(stop), ...stops.filter(item => item.id !== stop.id)].slice(0, LIMIT);
}

export function toggleMapFavorite(stops: TransitStopSearchResult[], stop: TransitStopSearchResult) {
  return stops.some(item => item.id === stop.id)
    ? stops.filter(item => item.id !== stop.id)
    : [storeStop(stop), ...stops];
}

export function saveMapStopHistory(history: MapStopHistory) {
  try { localStorage.setItem(MAP_STOP_HISTORY_KEY, JSON.stringify(history)); }
  catch { /* Continue in memory if browser storage is unavailable. */ }
}
