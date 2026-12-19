import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRouteStopsCache } from './routeStops';
import { resolveDepartureRoute } from './departureRoute';

const gid = (id: number) => '9091001000' + String(id).padStart(6, '0');
const origin = { id: 'sl:9221', name: 'Gärdet', coord: [59.34808, 18.10228] as [number, number] };
const gaerdet = [59.34516, 18.09897];
const ropsten = [59.35741, 18.10237];
const intermediate = [59.35001, 18.10003];
const path = [gaerdet, [59.3501, 18.10036], ropsten];

function platform(name: string, coord?: number[]) {
  return { type: 'platform', name: name + ', Stockholm', disassembledName: '2', coord,
    parent: { type: 'stop', disassembledName: name, name: name + ', Stockholm' } };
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
      kind: 'approximate',
      points: [{ name: 'Gärdet', coord: gaerdet }, { name: 'Mellan', coord: intermediate }, { name: 'Ropsten', coord: ropsten }],
      geometry: [],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('uses a same-leg fallback after an unrelated direct plan and never draws reversed geometry', async () => {
    const unrelated = { ...leg, stopSequence: [platform('Gärdet', gaerdet), platform('Karlaplan', ropsten)] };
    const reversed = { ...leg, coords: [...path].reverse() };
    const fetch = planner([{ journeys: [{ legs: [unrelated] }] }, { journeys: [{ legs: [reversed] }] }]);
    await expect(resolveDepartureRoute(origin, 'Ropsten', '13', 1)).resolves.toMatchObject({ kind: 'approximate', geometry: [] });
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
