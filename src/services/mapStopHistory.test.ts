import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransitStopSearchResult } from '../types/transit';
import { MAP_STOP_HISTORY_KEY, readMapStopHistory, recordMapStop, saveMapStopHistory, toggleMapFavorite } from './mapStopHistory';

const stop = (id: number): TransitStopSearchResult => ({
  id: `sl:${id}`, name: `Stop ${id}`, coord: [59.3, 18.1], distance: 80, locality: 'Stockholm',
  modes: ['bus', 'metro'], locationType: 'station', relevance: 20,
});

beforeEach(() => {
  vi.mocked(localStorage.getItem).mockReset();
  vi.mocked(localStorage.setItem).mockReset();
});

describe('map station history', () => {
  it('keeps eight unique recent stations, most recent first, without storing distance', () => {
    const earlier = Array.from({ length: 10 }, (_, index) => stop(index));
    const recent = recordMapStop(earlier, stop(3));
    expect(recent).toHaveLength(8);
    expect(recent[0]).toMatchObject({ id: 'sl:3', coord: [59.3, 18.1] });
    expect(recent[0]).not.toHaveProperty('distance');
    expect(recent.filter(item => item.id === 'sl:3')).toHaveLength(1);
  });

  it('stores favorites independently and tolerates invalid or unavailable storage', () => {
    const favorites = toggleMapFavorite([], stop(1));
    expect(toggleMapFavorite(favorites, stop(1))).toEqual([]);
    saveMapStopHistory({ favorites, recent: [] });
    expect(localStorage.setItem).toHaveBeenLastCalledWith(MAP_STOP_HISTORY_KEY, JSON.stringify({ favorites, recent: [] }));
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ favorites, recent: [null, { name: 'Bad' }] }));
    expect(readMapStopHistory()).toEqual({ favorites, recent: [] });
    vi.mocked(localStorage.getItem).mockReturnValue('broken');
    expect(readMapStopHistory()).toEqual({ favorites: [], recent: [] });
  });
});
