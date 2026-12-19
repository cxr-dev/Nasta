import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { setLocale } from '../stores/localeStore.svelte';
import { getSettings, replaceInMemory } from '../stores/settingsStore.svelte';
import type { LocationSnapshot } from '../services/geo';
import DiscoverPage from './DiscoverPage.svelte';

const { load, searchStops, requestLocation, prefetch, shared } = vi.hoisted(() => ({
  load: vi.fn(),
  searchStops: vi.fn(),
  requestLocation: vi.fn(),
  prefetch: vi.fn(),
  shared: { state: { position: null, access: 'unknown', accuracy: null, isLoading: false } as LocationSnapshot },
}));
vi.mock('../services/featureDiscoverySession', () => ({
  loadFeatureDiscovery: load,
  peekFeatureDiscovery: () => undefined,
  prefetchFeatureDiscovery: prefetch,
  FEATURE_DISCOVERY_VENUE_RADIUS: 1200,
}));
vi.mock('../services/geo', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/geo')>()),
  requestLocation,
  getLocationSnapshot: () => shared.state,
  subscribeToLocation: (callback: (snap: LocationSnapshot) => void) => {
    callback(shared.state);
    return () => {};
  },
}));
vi.mock('../providers/init', () => ({ transitService: { searchStops } }));

const slussen = { label: 'Slussen', lat: 59.32, lon: 18.071 };
const gardet = { label: 'Gärdet', lat: 59.34, lon: 18.1 };

afterEach(() => cleanup());

beforeEach(() => {
  vi.clearAllMocks();
  load.mockResolvedValue([]);
  setLocale('sv');
  shared.state = { position: null, access: 'unknown', accuracy: null, isLoading: false };
  replaceInMemory({ ...getSettings(), locationServicesEnabled: false });
});

describe('Upptäck', () => {
  it('switches from a map preselection to a manually searched station without requesting GPS', async () => {
    searchStops.mockResolvedValue([{ id: 'sl:2', name: 'Gärdet', locationType: 'stop', coord: [gardet.lat, gardet.lon] }]);
    const view = render(DiscoverPage, { props: { context: slussen } });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: slussen.lat, lon: slussen.lon, mode: 'beer' }));
    expect(prefetch).not.toHaveBeenCalled();
    await fireEvent.click(view.getByRole('button', { name: /Nära Slussen/ }));
    await fireEvent.input(view.getByRole('searchbox'), { target: { value: 'Gär' } });
    await fireEvent.click(await view.findByRole('button', { name: /^Gärdet$/ }));
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: gardet.lat, lon: gardet.lon, mode: 'beer' }));
    expect(requestLocation).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(view.getByRole('button', { name: /Nära Gärdet/ }));
  });

  it('uses the trip destination and preserves the Events tab when the map sends a new area', async () => {
    const view = render(DiscoverPage, { props: { journeyDestination: gardet } });
    await fireEvent.click(view.getByRole('button', { name: /Välj område/ }));
    await fireEvent.click(view.getByRole('button', { name: /Resans mål.*Gärdet/ }));
    await fireEvent.click(await view.findByRole('button', { name: 'Evenemang' }));
    await view.rerender({ context: slussen, journeyDestination: gardet });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: slussen.lat, lon: slussen.lon, mode: 'events' }));
    expect(view.getByRole('button', { name: 'Evenemang' }).getAttribute('aria-pressed')).toBe('true');
    expect(requestLocation).not.toHaveBeenCalled();
  });

  it('makes GPS opt-in and explains how to continue when permission is denied', async () => {
    requestLocation.mockResolvedValue(null);
    const view = render(DiscoverPage);
    expect(requestLocation).not.toHaveBeenCalled();
    await fireEvent.click(view.getByRole('button', { name: 'Använd min plats' }));
    expect(requestLocation).toHaveBeenCalledTimes(1);
    expect(await view.findByText(/fortfarande söka efter en station/)).toBeTruthy();
    expect(view.getByRole('searchbox')).toBeTruthy();
  });

  it('lets the user choose a specific category before granting location and sends only the needed provider query', async () => {
    requestLocation.mockResolvedValue([gardet.lat, gardet.lon]);
    load.mockImplementation(async ({ mode }) => mode === 'wineCocktail' ? [
      { id: 'wine-1', name: 'Vinbaren', lat: gardet.lat, lon: gardet.lon, _classified: 'wine' },
      { id: 'cocktail-1', name: 'Cocktailbaren', lat: gardet.lat, lon: gardet.lon, _classified: 'cocktail' },
    ] : []);
    const view = render(DiscoverPage);
    await fireEvent.click(view.getByRole('button', { name: 'Cocktailbarer' }));
    expect(requestLocation).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    await fireEvent.click(view.getByRole('button', { name: 'Använd min plats' }));
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: gardet.lat, lon: gardet.lon, mode: 'wineCocktail' }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(await view.findByText('Cocktailbaren')).toBeTruthy();
    expect(view.queryByText('Vinbaren')).toBeNull();
    expect(view.getByRole('button', { name: /Cocktailbaren/i })).toBeTruthy();
    expect(view.getByRole('button', { name: /Nära mig/ })).toBeTruthy();
  });

  it('keeps the existing station and results if a location update is denied', async () => {
    requestLocation.mockResolvedValue(null);
    const view = render(DiscoverPage, { props: { context: slussen } });
    await fireEvent.click(view.getByRole('button', { name: 'Använd min plats' }));
    expect(await view.findByText(/fortfarande ditt valda område/)).toBeTruthy();
    expect(view.getByRole('button', { name: /Nära Slussen/ })).toBeTruthy();
    expect(view.queryByRole('searchbox')).toBeNull();
  });

  it('only defaults to an already-granted shared location when enabled; a Map station wins', async () => {
    shared.state = { position: [gardet.lat, gardet.lon], access: 'granted', accuracy: 10, isLoading: false };
    const view = render(DiscoverPage);
    expect(view.getByRole('button', { name: /Välj område/ })).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
    replaceInMemory({ ...getSettings(), locationServicesEnabled: true });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: gardet.lat, lon: gardet.lon, mode: 'beer' }));
    expect(view.getByRole('button', { name: /Nära mig/ })).toBeTruthy();
    await view.rerender({ context: slussen });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ lat: slussen.lat, lon: slussen.lon, mode: 'beer' }));
    expect(view.getByRole('button', { name: /Nära Slussen/ })).toBeTruthy();
    expect(requestLocation).not.toHaveBeenCalled();
  });
});
