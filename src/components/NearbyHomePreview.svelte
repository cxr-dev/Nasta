<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { TransitStopSearchResult } from '../providers/types';
  import type { Stop } from '../types/page';
  import type { Segment } from '../types/page';
  import type { Departure } from '../types/departure';
  import { transitService } from '../providers/init';
  import type { NearbySession, NearbySessionSnapshot } from '../services/nearbySession';
  import { getLocationSnapshot, loadGrantedLocation, subscribeToLocation, type LocationSnapshot } from '../services/geo';
  import { getSettings } from '../stores/settingsStore.svelte';
  import { getT } from '../stores/localeStore.svelte';
  import { formatDistance } from '../services/geo';
  import TransportIcon from './TransportIcon.svelte';
  import { getTransportType } from '../lib/getTransportType';
  import NearbyMap from './NearbyMap.svelte';
  import FullscreenMapSurface from './FullscreenMapSurface.svelte';
  import SurfaceControl from './SurfaceControl.svelte';
  import { resolveDepartureRoute } from '../services/departureRoute';

  let {
    active = false,
    session,
    anchorStop,
    homeSegment = null,
    homeDepartures = [],
    onOpenNearby,
    onSelectStation,
  }: {
    active?: boolean;
    session: NearbySession;
    anchorStop: Stop | null;
    homeSegment?: Segment | null;
    homeDepartures?: Departure[];
    onOpenNearby: () => void;
    onSelectStation: (stop: TransitStopSearchResult) => void;
  } = $props();

  const settings = $derived(getSettings());
  const t = $derived(getT());
  const transportLabels = $derived({ bus: t.transportBus, metro: t.transportMetro, train: t.transportTrain, tram: t.transportTram, boat: t.transportBoat });
  let location = $state<LocationSnapshot>(getLocationSnapshot());
  let nearby = $state<NearbySessionSnapshot | null>(null);
  let sessionActive = false;
  let preferredOriginId: string | null = null;
  let selectedDepartureId = $state<string | null>(null);
  let unsubscribeLocation: (() => void) | null = null;
  let unsubscribeSession: (() => void) | null = null;
  let resolvedAnchor = $state<{ id: string; coord: [number, number] } | null>(null);
  let anchorCoord = $derived(anchorStop?.coord ?? (resolvedAnchor && resolvedAnchor.id === anchorStop?.id ? resolvedAnchor.coord : null));

  let mapCenter = $derived(anchorCoord ?? (settings.locationServicesEnabled ? location.position : null));
  let mapError = $state(false);
  let mapAttempt = $state(0);
  let mapFullscreen = $state(false);
  let routeGeometry = $state<[number, number][]>([]);
  let resetViewToken = $state(0);
  let mapHeading = $derived(anchorCoord && anchorStop ? `${t.violaAround} ${anchorStop.name}` : t.nearbyTitle);
  let stops = $derived.by(() => {
    const available = (nearby?.nearbyStops ?? []).filter((stop) => stop.coord);
    const origin = available.find((stop) => stop.name.toLocaleLowerCase() === anchorStop?.name.toLocaleLowerCase());
    return origin ? [origin, ...available.filter((stop) => stop.id !== origin.id)].slice(0, 3) : available.slice(0, 3);
  });
  let selectedStop = $derived(
    stops.find((stop) => stop.id === nearby?.selectedId) ?? stops[0] ?? null,
  );
  let selectedPreview = $derived(selectedStop ? nearby?.previews.get(selectedStop.id) : null);
  let savedRouteSelected = $derived(Boolean(selectedStop && homeSegment && selectedStop.name.toLocaleLowerCase() === homeSegment.fromStop.name.toLocaleLowerCase()));
  let departureOptions = $derived.by(() => {
    if (savedRouteSelected && homeDepartures.length) {
      return homeDepartures.map((departure, index) => ({
        id: `${departure.line}|${departure.time}|${departure.destination}|${index}`,
        line: departure.line,
        lineName: departure.lineName,
        destination: departure.destination,
        directionCode: departure.direction_code,
        minutes: departure.minutes,
        scheduledTime: departure.time,
        transportType: departure.transportType,
      }));
    }
    return selectedPreview?.state === 'ready' ? selectedPreview.departures.map((departure) => ({
      id: departure.id,
      line: departure.line,
      lineName: departure.lineName,
      destination: departure.destination,
      directionCode: departure.directionCode,
      minutes: departure.minutes,
      scheduledTime: departure.scheduledTime,
      transportType: getTransportType(departure.transportMode),
    })) : [];
  });
  let firstDeparture = $derived(departureOptions.find((departure) => departure.id === selectedDepartureId) ?? departureOptions[0] ?? null);
  const routeRequestKey = $derived(selectedStop && firstDeparture ? JSON.stringify([
    selectedStop.id, selectedStop.name, selectedStop.coord, firstDeparture.line, firstDeparture.destination, firstDeparture.directionCode,
  ]) : '');
  let followingDepartures = $derived(departureOptions.filter((departure) => departure.id !== firstDeparture?.id));

  function markerDetail(stop: TransitStopSearchResult): string {
    if (stop.distance == null || !Number.isFinite(stop.distance)) return '';
    if (stop.distance < 35) return '';
    return formatDistance(stop.distance / 1000);
  }

  function selectStop(stop: TransitStopSearchResult) {
    selectedDepartureId = null;
    session.selectStop(stop);
  }

  function activateSession() {
    const center = mapCenter;
    if (!active || !center) {
      if (sessionActive) session.deactivate();
      sessionActive = false;
      return;
    }
    if (!sessionActive) {
      session.setOrigin(center, settings.locationServicesEnabled ? location.accuracy : null);
      session.activate('nearby', null);
      sessionActive = true;
      return;
    }
    session.setOrigin(center, settings.locationServicesEnabled ? location.accuracy : null);
  }

  onMount(() => {
    unsubscribeLocation = subscribeToLocation((snapshot) => { location = snapshot; });
    unsubscribeSession = session.subscribe((snapshot) => {
      nearby = snapshot;
      if (preferredOriginId !== anchorStop?.id && anchorStop && snapshot.nearbyStops.length) {
        const origin = snapshot.nearbyStops.find((stop) => stop.name.toLocaleLowerCase() === anchorStop.name.toLocaleLowerCase());
        if (origin) {
          preferredOriginId = anchorStop.id;
          session.selectStop(origin);
        }
      }
    });
    if (settings.locationServicesEnabled) void loadGrantedLocation();
  });

  $effect(() => {
    if (!active) mapFullscreen = false;
  });

  $effect(() => {
    active;
    mapCenter;
    location.accuracy;
    settings.locationServicesEnabled;
    untrack(activateSession);
  });

  $effect(() => {
    if (active && settings.locationServicesEnabled && !location.position && !location.isLoading) {
      void loadGrantedLocation();
    }
  });

  $effect(() => {
    const savedStop = anchorStop;
    if (!active || !savedStop || anchorCoord || location.position) return;
    const controller = new AbortController();
    void transitService.searchStops(savedStop.name, controller.signal).then((results) => {
      if (controller.signal.aborted) return;
      const exact = results.find((stop) => stop.name.toLocaleLowerCase() === savedStop.name.toLocaleLowerCase());
      const sameId = results.find((stop) => stop.id === savedStop.id || stop.id.endsWith(savedStop.siteId));
      const match = exact ?? sameId ?? results[0];
      if (match?.coord) resolvedAnchor = { id: savedStop.id, coord: match.coord };
    }).catch(() => {});
    return () => controller.abort();
  });

  $effect(() => {
    const key = routeRequestKey;
    routeGeometry = [];
    if (!active || !key) return;
    const stop = untrack(() => selectedStop);
    const departure = untrack(() => firstDeparture);
    if (!stop || !departure) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 9000);
    void resolveDepartureRoute({ id: stop.id, name: stop.name, coord: stop.coord ?? null },
      departure.destination, departure.line, departure.directionCode, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        routeGeometry = result.geometry;
        if (result.geometry.length > 1) resetViewToken += 1;
      }
    }).finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  });

  onDestroy(() => {
    if (sessionActive) session.deactivate();
    unsubscribeLocation?.();
    unsubscribeSession?.();
  });
</script>

<section class="home-nearby" aria-label={mapHeading} aria-hidden={!active} inert={!active}>
  <div class="home-nearby-toolbar">
    <div class="home-nearby-heading">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
      <span><strong>{mapHeading}</strong>{#if mapCenter}<small>{anchorCoord ? t.violaSavedStop : t.violaCurrentLocation}</small>{/if}</span>
    </div>
    <button type="button" class="home-nearby-search" onclick={onOpenNearby}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5" stroke-linecap="round"/></svg>
      <span>{t.violaBrowseStops}</span>
    </button>
  </div>

  {#if mapCenter}
    <FullscreenMapSurface id="home-stop-map" label={mapHeading} bind:active={mapFullscreen}>
    {#snippet content(state)}
    <div class="home-nearby-map" class:home-nearby-map-fullscreen={state.fullscreen} data-has-route={routeGeometry.length >= 2}>
      {#key mapAttempt}
        {#if !mapError}
          <NearbyMap
            active={active && !!mapCenter}
            retainOnDeactivate
            interactionMode={state.fullscreen ? 'fullscreen' : 'embedded'}
            {location}
            {stops}
            selectedId={selectedStop?.id ?? null}
            center={selectedStop?.coord ?? mapCenter}
            fitStops={routeGeometry.length < 2}
            {routeGeometry}
            {resetViewToken}
            label={t.nearbyMap ?? 'Map of real nearby stops'}
            locationLabel={t.youAreHere ?? 'You are here'}
            markerStyle="label"
            {markerDetail}
            showLocationMarker={settings.locationServicesEnabled}
            onSelectStop={selectStop}
            onFatalError={() => { mapError = true; }}
          />
        {/if}
      {/key}
      {#if nearby?.loading && stops.length === 0 && !mapError}<div class="home-map-loading" aria-label={t.loading ?? 'Loading nearby stops'}></div>{/if}
      {#if mapError}<div class="home-map-unavailable"><span>{t.mapUnavailable ?? 'Map unavailable'}</span><button type="button" onclick={() => { mapError = false; mapAttempt += 1; }}>{t.retry ?? 'Retry'}</button></div>{/if}
      {#if state.fullscreen}
        <div class="home-map-close"><SurfaceControl kind="close" tone="overlay" label={t.minimizeMap} onclick={state.close} /></div>
      {:else}
      <button type="button" class="home-map-expand" onclick={state.open} aria-label={t.expandMap}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      {/if}
    </div>
    {/snippet}
    </FullscreenMapSurface>
  {:else}
    <div class="home-nearby-empty">
      <span>{t.locationPromptDesc ?? 'Choose a saved stop or enable location to see nearby stops on the map.'}</span>
      <button type="button" onclick={onOpenNearby}>{t.locationEnableBtn ?? 'Find nearby stops'}</button>
    </div>
  {/if}

  {#if selectedStop}
    <div class="home-nearby-departure">
      <div class="home-nearby-departure-heading">
        <h2>{settings.language === 'sv' ? 'Nästa från' : 'Next from'} {selectedStop.name}</h2>
        <span>{markerDetail(selectedStop)}</span>
      </div>
      {#if firstDeparture}
        <button type="button" class="home-nearby-ticket" onclick={() => onSelectStation(selectedStop)} aria-label={`${t.departures ?? 'Departures'} from ${selectedStop.name}: ${firstDeparture.line} ${firstDeparture.destination}, ${firstDeparture.minutes} ${t.minutesShort ?? 'min'}`}>
          <span class="home-nearby-ticket-top"><span class="home-nearby-line">{firstDeparture.line}</span><TransportIcon type={firstDeparture.transportType} size={17} /><span>{firstDeparture.lineName && firstDeparture.lineName !== firstDeparture.line ? firstDeparture.lineName : transportLabels[firstDeparture.transportType]}</span><span class="home-nearby-ticket-label">{t.nextDeparture ?? 'Next departure'}</span></span>
          <span class="home-nearby-ticket-main">
            <span><small>{t.violaTowards} {firstDeparture.destination}</small><strong>{firstDeparture.minutes <= 0 ? t.departureNow : firstDeparture.minutes}<span class="ticket-minute-unit">{firstDeparture.minutes > 0 ? ` ${t.minutesShort}` : ''}</span></strong></span>
            <time class="home-nearby-countdown">{firstDeparture.scheduledTime}</time>
          </span>
          <span class="home-nearby-ticket-bottom"><span><strong>{t.tripBoarding}</strong> {selectedStop.name}</span><span class="home-nearby-ticket-arrow"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></span>
        </button>
        {#if followingDepartures.length}
          <div class="home-nearby-following" aria-label={settings.language === 'sv' ? 'Kommande avgångar' : 'Upcoming departures'}>
            {#each followingDepartures as departure (departure.id)}
              <button type="button" class="home-nearby-row" aria-pressed={selectedDepartureId === departure.id} onclick={() => { selectedDepartureId = departure.id; }} aria-label={`${departure.line} ${departure.destination}, ${departure.minutes} ${t.minutesShort ?? 'min'}`}>
                <span class="home-nearby-row-line">{departure.line}</span><span class="home-nearby-row-copy"><strong>{settings.language === 'sv' ? 'mot' : 'to'} {departure.destination}</strong><small>{departure.lineName && departure.lineName !== departure.line ? departure.lineName : transportLabels[departure.transportType]} · {selectedStop.name}</small></span><span class="home-nearby-row-time"><strong>{departure.minutes}<small>{t.minutesShort ?? 'min'}</small></strong><time>{departure.scheduledTime}</time></span>
              </button>
            {/each}
          </div>
        {/if}
      {:else if selectedPreview?.state === 'loading' || nearby?.loading}
        <div class="home-nearby-ticket-skeleton" aria-hidden="true"></div>
      {:else}
        <button type="button" class="home-nearby-empty-departure" onclick={() => onSelectStation(selectedStop)}>{t.nearbyNoDepartures ?? 'Open stop departures'} <span aria-hidden="true">→</span></button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .home-nearby { position: relative; z-index: 3; margin: 0 calc(-1 * var(--page-gutter)) 20px; padding: 0 14px 8px; border-radius: 25px 25px 0 0; background: var(--bg); color: var(--text); font-family: 'Viola', sans-serif; }
  .home-nearby-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 62px; padding: 0 7px; }
  .home-nearby-heading { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .home-nearby-heading > svg { width: 21px; height: 21px; flex: 0 0 auto; color: var(--accent); }
  .home-nearby-heading span { display: grid; gap: 3px; min-width: 0; }
  .home-nearby-heading strong { overflow: hidden; color: var(--text); font-size: 14px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-heading small { color: var(--text-secondary); font-size: 10px; }
  .home-nearby-search,.home-map-expand { display: grid; place-items: center; width: 44px; height: 44px; flex: 0 0 44px; border: 0; border-radius: 50%; background: var(--surface-emphasis); color: var(--accent); cursor: pointer; }
  .home-nearby-search svg,.home-map-expand svg { width: 21px; height: 21px; }
  .home-nearby-search { width: auto; flex-basis: auto; gap: 6px; padding: 0 10px; border-radius: 10px; grid-auto-flow: column; font: inherit; font-size: 12px; font-weight: 600; }
  .home-nearby-search svg { width: 17px; height: 17px; }
  .home-nearby:has(:global(.fullscreen)) { z-index: 500; }
  .home-nearby-map.home-nearby-map-fullscreen { height: 100%; border-radius: 0; box-shadow: none; }
  .home-map-close { position: absolute; z-index: 3; top: calc(12px + env(safe-area-inset-top)); right: 12px; }
  .home-nearby-map { position: relative; height: 305px; overflow: hidden; isolation: isolate; border-radius: 22px; background: var(--journey-map-bg); box-shadow: 0 5px 14px #4f321217; }
  .home-map-unavailable { position: absolute; z-index: 2; inset: 0; display: grid; align-content: center; justify-items: center; gap: 9px; background: var(--surface-emphasis); color: var(--text-secondary); font-size: 12px; }
  .home-map-unavailable button { min-height: 36px; padding: 0 12px; border: 0; border-radius: 99px; background: var(--accent); color: var(--text-on-accent); font: inherit; font-weight: 500; }
  .home-map-expand { position: absolute; z-index: 2; right: 10px; bottom: 10px; display: grid; place-items: center; width: 36px; height: 36px; min-height: 36px; border: 0; border-radius: 50%; background: var(--surface-elevated); color: var(--text-secondary); box-shadow: 0 2px 8px var(--shadow-tint); cursor: pointer; }
  .home-map-expand svg { width: 18px; height: 18px; }
  .home-nearby-departure { padding: 19px 6px 0; }
  .home-nearby-departure-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
  .home-nearby-departure-heading h2 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -.02em; line-height: 1.3; text-wrap: balance; }
  .home-nearby-departure-heading > span { flex: 0 0 auto; color: var(--text-secondary); font-size: 11px; }
  .home-nearby-ticket { position: relative; display: grid; gap: 11px; width: 100%; min-height: 154px; padding: 14px 17px 12px; border: 0; border-radius: 21px; background: radial-gradient(circle at 0 calc(100% - 45px), var(--bg) 0 6px, transparent 6.5px), radial-gradient(circle at 100% calc(100% - 45px), var(--bg) 0 6px, transparent 6.5px), var(--departure-ticket); color: var(--departure-ticket-text); box-shadow: 0 12px 24px #00000021; text-align: left; cursor: pointer; }
  .home-nearby-ticket-top,.home-nearby-ticket-bottom { display: flex; align-items: center; gap: 9px; }
  .home-nearby-ticket-top { font-size: 12px; font-weight: 500; }
  .home-nearby-ticket-top :global(.transport-icon) { color: var(--departure-ticket-text); }
  .home-nearby-line { display: grid; place-items: center; min-width: 38px; height: 30px; padding: 0 7px; border-radius: 11px; background: #fff8ee; color: #b7350a; font-size: 14px; font-weight: 700; }
  .home-nearby-ticket-label { margin-left: auto; padding: 6px 9px; border-radius: 99px; background: rgba(40,21,14,.74); color: #fff8ee; font-size: 10px; }
  .home-nearby-ticket-main { display: flex; align-items: end; justify-content: space-between; gap: 12px; }
  .home-nearby-ticket-main > span:first-child { display: grid; gap: 3px; min-width: 0; }
  .home-nearby-ticket-main small { color: var(--departure-ticket-text); font-size: 10px; }
  .home-nearby-ticket-main strong { overflow: hidden; color: #fff8ed; font-size: 24px; font-weight: 500; letter-spacing: -.03em; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-countdown { display: grid; flex: 0 0 auto; justify-items: end; color: #fff8ed; font-size: 24px; font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: -.04em; line-height: 1; }
  .home-nearby-ticket-bottom { justify-content: space-between; min-height: 34px; padding-top: 9px; border-top: 1px dashed #ffe5ce7a; color: var(--departure-ticket-text); font-size: 10px; }
  .home-nearby-ticket-bottom > span { display: inline-flex; align-items: center; gap: 5px; }
  .home-nearby-ticket-bottom svg { width: 16px; height: 16px; stroke: currentColor; stroke-width: 1.8; }
  .home-nearby-ticket-arrow { display: grid !important; place-items: center; width: 34px; height: 34px; margin-top: -8px; border-radius: 50%; background: #fff8ee; color: #b7350a; }
  .home-nearby-ticket-arrow svg { width: 19px; height: 19px; }
  .home-nearby-following { padding: 9px 2px 0; }
  .home-nearby-row { display: grid; grid-template-columns: 42px minmax(0,1fr) auto; align-items: center; gap: 10px; width: 100%; min-height: 62px; padding: 8px 1px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--text) 8%, transparent); background: transparent; color: var(--text); text-align: left; cursor: pointer; }
  .home-nearby-row:last-child { border-bottom: 0; }
  .home-nearby-row-line { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--accent-subtle); color: var(--accent); font-size: 13px; font-weight: 700; }
  .home-nearby-row-copy,.home-nearby-row-time { display: grid; gap: 3px; min-width: 0; }
  .home-nearby-row-copy strong { overflow: hidden; font-size: 14px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-row-copy small { overflow: hidden; color: var(--text-secondary); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-row-time { justify-items: end; font-variant-numeric: tabular-nums; }
  .home-nearby-row-time strong { font-size: 19px; font-weight: 500; line-height: 1; }
  .home-nearby-row-time strong small { margin-left: 3px; font-size: 11px; }
  .home-nearby-row-time time { color: var(--text-secondary); font-size: 11px; }
  .home-nearby-ticket-skeleton { height: 154px; border-radius: 21px; background: var(--surface-emphasis); }
  .home-nearby-empty-departure { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px; padding: 0 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); color: var(--text); font: inherit; font-size: 13px; font-weight: 600; text-align: left; }
  .home-nearby-empty button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 14px; background: var(--accent); color: var(--text-on-accent); font: inherit; font-size: 13px; font-weight: 700; }
  .home-nearby-empty { display: grid; justify-items: start; gap: 12px; padding: 20px; border-radius: 22px; background: var(--surface); color: var(--text-secondary); font-size: 13px; line-height: 1.45; }
  .home-map-loading { position: absolute; z-index: 1; inset: 0; pointer-events: none; background: linear-gradient(90deg,transparent,rgba(255,255,255,.18),transparent); background-size: 200% 100%; animation: home-map-loading 1.4s ease infinite; }
  .ticket-minute-unit { font-size: inherit; }
  .home-nearby-ticket-top > span:nth-of-type(2) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-line, .home-nearby-ticket-label { flex-shrink: 0; }
  .home-nearby-ticket-main small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .home-nearby-search:hover, .home-map-expand:hover { background: var(--surface-pressed); }
  .home-nearby-ticket:active { transform: scale(.99); }
  .home-nearby-row:active { background: var(--surface-hover); }
  .home-nearby-row[aria-pressed='true'] .home-nearby-row-line { background: var(--accent); color: var(--text-on-accent); }
  @media (min-width: 768px) { .home-nearby { padding-inline: 24px; } .home-nearby-map { height: 360px; } }
  @media (max-width: 360px) { .home-nearby-map { height: 280px; } .home-nearby-departure-heading h2 { font-size: 16px; } .home-nearby-ticket-label { font-size: 9px; } }
  @keyframes home-map-loading { to { background-position-x: -200%; } }
  @media (prefers-reduced-motion: reduce) { .home-nearby-ticket-skeleton,.home-map-loading { animation: none; } }
</style>
