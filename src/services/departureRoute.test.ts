import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRouteStopsCache } from './routeStops';
import { resolveDepartureRoute } from './departureRoute';
import { gardetShape, gardetShortcut, gardetStops } from '../../tests/fixtures/gardetRoute';

const gid = (id: number) => '9091001000' + String(id).padStart(6, '0');
const origin = { id: 'sl:9221', name: 'Gärdet', coord: [59.34808, 18.10228] as [number, number] };
const gaerdet = [59.34516, 18.09897];
const ropsten = [59.35741, 18.10237];
const intermediate = [59.35001, 18.10003];
const path = [gaerdet, [59.3501, 18.10036], ropsten];

function platform(name: string, coord?: number[], stopId?: string) {
  return { type: 'platform', name: name + ', Stockholm', disassembledName: '2', coord,
    parent: { type: 'stop', disassembledName: name, name: name + ', Stockholm', properties: stopId ? { stopId } : undefined } };
}

const leg = {
  transportation: { name: 'Tunnelbana tunnelbanans röda linje 13', disassembledName: '13' },
  stopSequence: [platform('Gärdet', gaerdet), platform('Mellan', intermediate), platform('Ropsten', ropsten)],
  coords: path,
};

function planner(replies: unknown[] = [{ journeys: [{ legs: [leg] }] }], locations: unknown[] = [
  { id: gid(9220), name: 'Stockholm, Ropsten', disassembledName: 'Ropsten', type: 'stop', isBest: true, coord: [59.358, 18.10342] },
]) {
  const mock = vi.fn(async (url: string, _options?: RequestInit) => {
    const data = url.includes('/stop-finder') ? { locations } : replies.shift() ?? { journeys: [] };
    return new Response(JSON.stringify(data));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => {
  clearRouteStopsCache();
  vi.unstubAllGlobals();
});

describe('resolveDepartureRoute', () => {
  it('uses the exact SL Site GIDs and reads ordered named stops and geometry from one leg', async () => {
    const fetch = planner();
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toEqual({
      kind: 'geometry',
      points: [{ name: 'Gärdet', coord: gaerdet }, { name: 'Mellan', coord: intermediate }, { name: 'Ropsten', coord: ropsten }],
      geometry: path,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    const trip = new URL(fetch.mock.calls[1][0]);
    expect(trip.searchParams.get('name_origin')).toBe(gid(9221));
    expect(trip.searchParams.get('name_destination')).toBe(gid(9220));
    expect(trip.searchParams.get('gen_c')).toBe('true');
  });

  it('renders bus 2 towards Sofia using the actual terminal Barnängen', async () => {
    const from = [59.32994, 18.073259] as [number, number];
    const to = [59.309777, 18.096741];
    const terminal = { ...platform('Barnängen', to), parent: {
      ...platform('Barnängen', to).parent, properties: { stopId: '18010881' },
    } };
    const exact = {
      transportation: { disassembledName: '2', destination: { id: '18010881', name: 'Sofia' } },
      origin: platform('Karl XII:s torg', from), destination: terminal,
      stopSequence: [platform('Karl XII:s torg', from), terminal], coords: [from, to],
    };
    const wrong = { ...exact, transportation: { ...exact.transportation, destination: { id: '18001299', name: 'Sofia' } } };
    planner([{ journeys: [{ legs: [wrong] }, { legs: [exact] }] }], [
      { id: gid(1299), name: 'Stockholm, Sofia', disassembledName: 'Sofia', type: 'stop', coord: [59.309951, 18.096229] },
    ]);
    const result = await resolveDepartureRoute({ id: 'sl:1023', name: 'Karl XII:s torg', coord: from }, 'Sofia', '2', 1);
    expect(result.kind).toBe('geometry');
    expect(result.points.map(point => point.name)).toEqual(['Karl XII:s torg', 'Barnängen']);
    expect(result.geometry).toEqual([from, to]);
  });

  it('tries Essingetorget for line 1 and never draws a same-line trip ending early at Broparken', async () => {
    const from = [59.342929, 18.11035] as [number, number];
    const broparken = [59.32407, 17.994594];
    const essingetorget = [59.320559, 17.98844];
    const terminal = (name: string, coord: number[], stopId: string) => ({
      ...platform(name, coord), parent: { ...platform(name, coord).parent, properties: { stopId } },
    });
    const legTo = (end: ReturnType<typeof terminal>, coords: number[][]) => ({
      transportation: { disassembledName: '1', destination: { id: '18010736', name: 'Stora Essingen' } },
      stopSequence: [platform('Östhammarsgatan', from), end], coords,
    });
    const first = legTo(terminal('Broparken', broparken, '18010455'), [from, broparken]);
    const second = legTo(terminal('Essingetorget', essingetorget, '18010736'), [from, broparken, essingetorget]);
    const fetch = planner([{ journeys: [{ legs: [first] }] }, { journeys: [{ legs: [second] }] }], [
      { id: gid(9811), disassembledName: 'Stora Essingen', type: 'stop', isBest: true, coord: broparken },
      { id: '9091001001001280', disassembledName: 'Stora Essingen (Essingetorget)', type: 'stop', coord: essingetorget },
    ]);
    const result = await resolveDepartureRoute({ id: 'sl:1175', name: 'Östhammarsgatan', coord: from }, 'Stora Essingen', '1', 1);
    expect(result.kind).toBe('geometry');
    expect(result.points.at(-1)?.name).toBe('Essingetorget');
    expect(result.geometry).toEqual([from, broparken, essingetorget]);
    expect(fetch.mock.calls.slice(1).map(([url]) => new URL(url).searchParams.get('name_destination')))
      .toEqual([gid(9811), '9091001001001280']);
  });

  describe('line 1 from Gärdet to Stora Essingen', () => {
    const destination = { id: '9091001001001280', disassembledName: 'Stora Essingen', type: 'stop', coord: gardetStops.at(-1)!.coord };
    const sequence = gardetStops.map((stop, i) => platform(stop.name, stop.coord,
      i === gardetStops.length - 1 ? '18010736' : undefined));
    const trip = (coords: number[][], stopSequence = sequence) => ({ journeys: [{ legs: [{
      transportation: { disassembledName: '1', destination: { id: '18010736', name: 'Stora Essingen' } },
      coords, stopSequence,
    }] }] });
    const resolve = () => resolveDepartureRoute(origin, 'Stora Essingen', '1', 1);

    it('replaces a shortcut through central Stockholm with the complete official shape', async () => {
      const fetch = planner([trip(gardetShortcut), trip(gardetShape)], [destination]);
      const result = await resolve();
      expect(result.kind).toBe('geometry');
      expect(result.geometry).toEqual(gardetShape);
      expect(result.points).toEqual(gardetStops);
      expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('keeps the stop order, never draws the shortcut and does not cache the incomplete route', async () => {
      planner([trip(gardetShortcut), trip(gardetShortcut), trip(gardetShape)], [destination]);
      await expect(resolve()).resolves.toEqual({ kind: 'stops-only', points: gardetStops, geometry: [] });
      await expect(resolve()).resolves.toMatchObject({ kind: 'geometry', geometry: gardetShape });
    });

    it('does not recover using a different stopping pattern', async () => {
      const differentPattern = sequence.filter((_, index) => index !== 8);
      planner([trip(gardetShortcut), trip(gardetShape, differentPattern)], [destination]);
      await expect(resolve()).resolves.toEqual({ kind: 'stops-only', points: gardetStops, geometry: [] });
    });
  });

  it('checks the order in which the geometry passes stops, not only proximity', async () => {
    const a = [59.347, 18.103];
    const b = [59.349, 18.096];
    const coords = [gaerdet, b, a, ropsten];
    const data = { journeys: [{ legs: [{ ...leg, coords,
      stopSequence: [platform('Gärdet', gaerdet), platform('A', a), platform('B', b), platform('Ropsten', ropsten)],
    }] }] };
    planner([data, data]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toMatchObject({ kind: 'stops-only', geometry: [] });
  });

  it('does not re-pad a global origin id', async () => {
    const fetch = planner();
    await resolveDepartureRoute({ ...origin, id: gid(9221) }, 'Ropsten', '13', 1);
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get('name_origin')).toBe(gid(9221));
  });

  it('does not resolve a different destination name from the search fallback', async () => {
    const fetch = planner([], [{ id: gid(9220), name: 'Stockholm, Other', disassembledName: 'Other', type: 'stop' }]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toEqual({ kind: 'unavailable', points: [], geometry: [] });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects a matching line on another leg that starts or finishes elsewhere', async () => {
    const otherOrigin = { ...leg, stopSequence: [platform('Karlaplan', gaerdet), platform('Ropsten', ropsten)] };
    const otherDestination = { ...leg, stopSequence: [platform('Gärdet', gaerdet), platform('Hjorthagen', ropsten)] };
    const wrongLine = { ...leg, transportation: { disassembledName: '130', name: '13' } };
    const wrongDirection = { ...leg, direction_code: 2 };
    const bad = { journeys: [{ legs: [otherOrigin, otherDestination, wrongLine, wrongDirection] }] };
    planner([bad, bad]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toEqual({ kind: 'unavailable', points: [], geometry: [] });
  });

  it('keeps only verified stop order without guessing a polyline when geometry is invalid', async () => {
    const fetch = planner([{ journeys: [{ legs: [{ ...leg, coords: [[0, 0], [1, 1]] }] }] }]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toEqual({
      kind: 'stops-only',
      points: [{ name: 'Gärdet', coord: gaerdet }, { name: 'Mellan', coord: intermediate }, { name: 'Ropsten', coord: ropsten }],
      geometry: [],
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('uses a same-leg fallback after an unrelated direct plan and never draws reversed geometry', async () => {
    const unrelated = { ...leg, stopSequence: [platform('Gärdet', gaerdet), platform('Karlaplan', ropsten)] };
    const reversed = { ...leg, coords: [...path].reverse() };
    const fetch = planner([{ journeys: [{ legs: [unrelated] }] }, { journeys: [{ legs: [reversed] }] }]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toMatchObject({ kind: 'stops-only', geometry: [] });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not accept a differently located stop that has the same name', async () => {
    const wrong = { ...leg, stopSequence: [platform('Gärdet', [59, 18]), platform('Ropsten', ropsten)] };
    planner([{ journeys: [{ legs: [wrong] }] }]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toMatchObject({ kind: 'unavailable' });
  });

  it('does not query SL for an unrelated provider or an already aborted request', async () => {
    const fetch = planner();
    await expect(resolveDepartureRoute({ ...origin, id: 'other:13' }, 'Ropsten', '13', 1)).resolves.toMatchObject({ kind: 'unavailable' });
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1, AbortSignal.abort())).resolves.toMatchObject({ kind: 'unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
