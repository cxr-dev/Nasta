<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { DepartureFetchDiagnostics, TransitDeparture, TransitStopSearchResult } from '../providers/types';
  import { transitService } from '../providers/init';
  import {
    formatDistance,
    getLocationSnapshot,
    isDistanceReliable,
    loadGrantedLocation,
    requestLocation,
    subscribeToLocation,
    type LocationSnapshot,
  } from '../services/geo';
  import { getSettings, setLocationServicesEnabled } from '../stores/settingsStore.svelte';
  import { translations } from '../lib/i18n';
  import { resolveLocale } from '../stores/localeStore.svelte';
  import { primaryStopMode } from '../lib/nearbyTransport';
  import { getTransportType } from '../lib/getTransportType';
  import { openWalkingDirections } from '../lib/openWalkingDirections';
  import { rankStopSearchResults } from '../services/stopSearchRanking';
  import { createNearbySession, type NearbySession, type NearbySessionSnapshot } from '../services/nearbySession';
  import MapViewer from './MapViewer.svelte';
  import NearbyMapViewport from './NearbyMapViewport.svelte';
  import NearbyMapDrawer from './NearbyMapDrawer.svelte';
  import NearbyMap from './NearbyMap.svelte';
  import StationTopbar from './StationTopbar.svelte';
  import StationDepartureCard from './StationDepartureCard.svelte';
  import TransportIcon from './TransportIcon.svelte';
  const STOCKHOLM_CENTER: [number, number] = [59.33, 18.06];
  type LocationStatusState = 'off' | 'searching' | 'ready' | 'blocked' | 'unavailable' | 'permission';
  type UtilityView = 'nearby' | 'board';
  type PreviewState =
    | { state: 'loading' }
    | { state: 'ready'; departures: TransitDeparture[] }
    | { state: 'empty' }
    | { state: 'unavailable' };

  let {
    onBack,
    onBoardBack,
    onSelectStation,
    onEditToggle,
    onOpenSettings,
    boardStop = null,
    view = 'nearby',
    preview = false,
    prepareMap = false,
    openMapRequest = 0,
    session = null,
  }: {
    onBack: () => void;
    onBoardBack?: () => void;
    onSelectStation?: (stop: TransitStopSearchResult) => void;
    onEditToggle?: () => void;
    onOpenSettings?: () => void;
    boardStop?: TransitStopSearchResult | null;
    view?: UtilityView;
    preview?: boolean;
    prepareMap?: boolean;
    openMapRequest?: number;
    session?: NearbySession | null;
  } = $props();

  let nearbySession: NearbySession | null = null;

  function getNearbySession(): NearbySession {
    if (nearbySession) return nearbySession;
    nearbySession = session ?? createNearbySession({
      transit: transitService,
      clock: {
        now: () => performance.now(),
        setTimeout: (callback, delay) => window.setTimeout(callback, delay),
        clearTimeout: (handle) => window.clearTimeout(handle),
        setInterval: (callback, delay) => window.setInterval(callback, delay),
        clearInterval: (handle) => window.clearInterval(handle),
      },
    });
    return nearbySession;
  }

  let settings = $derived(getSettings());
  let t = $derived(translations[resolveLocale(settings.language)]);
  let location = $state<LocationSnapshot>(getLocationSnapshot());
  let nearbyStops = $state<TransitStopSearchResult[]>([]);
  let mapStops = $state<TransitStopSearchResult[]>([]);
  let searchResults = $state<TransitStopSearchResult[]>([]);
  let query = $state('');
  let loading = $state(false);
  let searching = $state(false);
  let error = $state<string | null>(null);
  let locationActionMessage = $state<string | null>(null);
  let searchError = $state<string | null>(null);
  let nearbyMapError = $state(false);
  let nearbyMapReady = $state(false);
  let nearbyMapAttempt = $state(0);
  let boardMapError = $state(false);
  let boardMapAttempt = $state(0);
  let selectedId = $state<string | null>(null);
  let boardDepartures = $state<TransitDeparture[]>([]);
  let boardLoading = $state(false);
  let boardRefreshing = $state(false);
  let boardError = $state(false);
  let boardEmptyState = $state<'none' | 'empty' | 'invalid'>('none');
  let boardDiagnostics = $state<DepartureFetchDiagnostics | undefined>(undefined);
  let boardStopDeviations = $state<any[]>([]);
  let boardExtendedForecast = $state(false);
  let boardSelectedDepartureId = $state<string | null>(null);
  let boardDepartureStops = $state<Map<string, { names: string[]; loading: boolean }>>(new Map());
  let boardCopyConfirmation = $state(false);
  let previews = $state<Map<string, PreviewState>>(new Map());
  let locationAnnouncement = $state('');
  let showNetworkMap = $state(false);
  let locationUnsubscribe: (() => void) | null = null;
  let sessionUnsubscribe: (() => void) | null = null;
  let mounted = $state(false);
  let utilityActive = $state(false);
  let nearbyMapFullscreen = $state(false);
  let showNearbyList = $state(false);
  let listEntryButton = $state<HTMLButtonElement>();
  let mapEntryButton = $state<HTMLButtonElement>();
  let mapStop = $state<TransitStopSearchResult | null>(null);
  let mapFocus = $state<{ coord: [number, number]; revealOnly: boolean; maxVisibleFraction: number } | null>(null);
  let mapResetToken = $state(0);
  let surfaceEl = $state<HTMLElement | null>(null);

  let hasLocation = $derived(Boolean(location.position));
  let locationEnabled = $derived(Boolean(settings.locationServicesEnabled));
  let displayedStops = $derived(query.trim().length >= 2 ? searchResults : nearbyStops);
  let mapPage = $derived(settings.design === 'viola');
  let mapCenter = $derived(locationEnabled && location.position ? location.position : STOCKHOLM_CENTER);
  let mapMarkers = $derived.by(() => {
    const source = query.trim().length >= 2 ? searchResults : hasLocation && locationEnabled ? mapStops : [];
    if (!mapStop?.coord || source.some((stop) => stop.id === mapStop?.id && stop.coord)) return source;
    return [mapStop, ...source.filter((stop) => stop.id !== mapStop?.id)];
  });
  let nearestStop = $derived(hasLocation && locationEnabled ? nearbyStops[0] ?? null : null);
  let nearestPreview = $derived(nearestStop ? previews.get(nearestStop.id) : null);
  let locationStatus = $derived.by((): { state: LocationStatusState; label: string } => {
    if (!locationEnabled) return { state: 'off', label: t.nearbyLocationOff ?? 'Location off' };
    if (location.position) return { state: 'ready', label: t.nearbyLocationReady ?? 'Your location' };
    if (location.isLoading) return { state: 'searching', label: t.nearbyLocationSearching ?? 'Finding your location...' };
    if (location.access === 'denied') return { state: 'blocked', label: t.nearbyLocationBlocked ?? 'Location blocked' };
    if (location.access === 'unsupported') return { state: 'unavailable', label: t.nearbyLocationUnavailable ?? 'Location unavailable' };
    return { state: 'permission', label: t.nearbyLocationPermission ?? 'Allow location' };
  });
  let boardCopy = $derived({
    noDepartures: t.nearbyNoDepartures,
    invalidData: t.nearbyInvalidData,
    details: t.nearbyTechnicalDetails,
    copy: t.nearbyCopyDetails,
    copied: t.nearbyDetailsCopied,
    refreshing: t.nearbyRefreshing,
    stale: t.nearbyShowingStale,
    nextService: t.nearbyNextService,
  });

  function stopDistance(stop: TransitStopSearchResult): string {
    if (stop.distance == null || !isDistanceReliable(stop.distance, location.accuracy)) return '';
    return formatDistance(stop.distance / 1000);
  }

  function departureLabel(departure: TransitDeparture): string {
    if (departure.minutes <= 0) return t.departureNow ?? 'Nu';
    return `${departure.minutes} ${t.minutesShort ?? 'min'}`;
  }

  function isSearchMode(): boolean {
    return query.trim().length >= 2;
  }

  async function loadNearby(position: [number, number]) {
    getNearbySession().setOrigin(position, location.accuracy);
    await getNearbySession().refresh();
  }

  async function useLocation() {
    locationActionMessage = null;
    setLocationServicesEnabled(true);
    const position = await requestLocation();
    if (!position && location.access === 'denied') {
      locationActionMessage = t.nearbyLocationSettings ?? 'Tillåt platsåtkomst i webbläsarens inställningar.';
    }
  }

  $effect(() => {
    openMapRequest;
    showNearbyList = false;
  });

  async function switchNearbyList(list: boolean) {
    showNearbyList = list;
    await tick();
    (list ? mapEntryButton : listEntryButton)?.focus({ preventScroll: true });
  }

  function useMapPosition() {
    if (locationEnabled && location.position) {
      // Keep my position in the visible map, above the half-height drawer.
      mapFocus = { coord: location.position, revealOnly: false, maxVisibleFraction: .38 };
    } else {
      void useLocation();
    }
  }

  let positionLabel = $derived(locationEnabled && hasLocation ? t.mapRecenter : locationEnabled
    ? (location.access === 'denied' || location.access === 'prompt' ? t.nearbyLocationPermission : t.nearbyLocationTryAgain)
    : t.locationEnableBtn);

  function retryNearbyMap() {
    nearbyMapError = false;
    nearbyMapReady = false;
    nearbyMapAttempt += 1;
  }

  function retryBoardMap() {
    boardMapError = false;
    boardMapAttempt += 1;
  }

  async function runSearch() {
    getNearbySession().setQuery(query);
    await getNearbySession().refresh();
  }

  function handleSearchInput() {
    getNearbySession().setQuery(query);
  }

  function currentStopDeviations(deviations: unknown[], stopId: string): any[] {
    const siteId = stopId.replace(/^sl:/, '');
    return deviations.filter((deviation) => {
      if (!deviation || typeof deviation !== 'object') return false;
      const item = deviation as Record<string, unknown>;
      const scopedId = item.site_id ?? item.siteId ?? item.stop_id ?? item.stopId;
      return scopedId == null || String(scopedId) === siteId;
    });
  }

  function extendedDepartureLabel(departure: TransitDeparture): string {
    if (departure.expectedTime == null) return departure.scheduledTime;
    const departureDate = new Date(departure.expectedTime);
    const now = new Date();
    const stockholmDate = (date: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    const dayLabel = stockholmDate(departureDate) === stockholmDate(now) ? t.today : t.tomorrow;
    const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(departureDate);
    return `${dayLabel} ${time}`;
  }

  function resetBoardDepartureSelection() {
    boardSelectedDepartureId = null;
    boardDepartureStops = new Map();
  }

  async function toggleBoardDeparture(departure: TransitDeparture) {
    if (!boardStop) return;
    const opening = boardSelectedDepartureId !== departure.id;
    boardSelectedDepartureId = opening ? departure.id : null;
    if (!opening) return;
    const key = `${departure.line}|${departure.directionCode}|${departure.destination}`;
    const existing = boardDepartureStops.get(key);
    if (existing) return;
    boardDepartureStops = new Map(boardDepartureStops).set(key, { names: [], loading: true });
    try {
      const sequence = await transitService.getStopSequence(
        boardStop.id,
        departure.destination,
        departure.line,
        departure.directionCode,
      );
      if (boardSelectedDepartureId !== departure.id) return;
      const names = [
        boardStop.name,
        ...(sequence?.stops ?? []).map((stop) => stop.stopName),
        departure.destination,
      ].filter(Boolean).filter((name, index, arr) => index === 0 || name !== arr[index - 1]);
      const next = new Map(boardDepartureStops);
      next.set(key, { names, loading: false });
      boardDepartureStops = next;
    } catch {
      if (boardSelectedDepartureId === departure.id) {
        const next = new Map(boardDepartureStops);
        next.set(key, { names: [], loading: false });
        boardDepartureStops = next;
      }
    }
  }

  function deviationMessage(deviation: unknown): string {
    if (!deviation || typeof deviation !== 'object') return '';
    const message = (deviation as Record<string, unknown>).message;
    return typeof message === 'string' ? message.trim() : '';
  }

  function refreshBoard() {
    boardCopyConfirmation = false;
    return getNearbySession().refresh();
  }

  function openDirections() {
    const coord = boardStop?.coord;
    if (!coord) return;
    openWalkingDirections(coord[0], coord[1]);
  }

  function selectStop(stop: TransitStopSearchResult) {
    selectedId = stop.id;
    getNearbySession().selectStop(stop);
    onSelectStation?.(stop);
  }

  function returnToNearby() {
    onBoardBack?.();
    setTimeout(() => {
      [...(surfaceEl?.querySelectorAll<HTMLElement>('.station-card') ?? [])]
        .find((card) => card.dataset.stopId === boardStop?.id)
        ?.focus({ preventScroll: true });
    }, 100);
  }

  function departureUrgencyLabel(departure: TransitDeparture): string {
    return departure.minutes > 0 && departure.minutes <= 3 ? (t.departureSoon ?? 'Snart') : '';
  }

  function selectStopFromMap(stop: TransitStopSearchResult, revealOnly: boolean) {
    mapStop = stop;
    if (stop.coord) mapFocus = { coord: stop.coord, revealOnly, maxVisibleFraction: mapPage ? .38 : .48 };
  }

  function copyBoardDiagnostics() {
    if (!boardStop) return;
    const diagnostics = boardDiagnostics;
    const text = [
      `siteId=${boardStop.id.replace(/^sl:/, '')}`,
      `requestedAt=${diagnostics?.requestedAt ?? 'unknown'}`,
      `durationMs=${diagnostics?.durationMs ?? 'unknown'}`,
      `forecastMinutes=${diagnostics?.forecastMinutes ?? 'unknown'}`,
      `httpStatus=${diagnostics?.httpStatus ?? 'unknown'}`,
      `raw=${diagnostics?.rawCount ?? 'unknown'}`,
      `valid=${diagnostics?.validCount ?? 'unknown'}`,
      `stale=${diagnostics?.staleCount ?? 'unknown'}`,
      `invalid=${diagnostics?.invalidCount ?? 'unknown'}`,
    ].join('\n');
    const write = navigator.clipboard?.writeText(text);
    if (write) void write.then(() => { boardCopyConfirmation = true; }).catch(() => undefined);
  }

  function departureCountdownColor(departure: TransitDeparture): string {
    return departure.minutes <= 3 ? 'var(--accent)' : 'var(--text)';
  }

  async function loadInitialLocation() {
    const position = await loadGrantedLocation();
    if (position && settings.locationServicesEnabled && !location.position) {
      location = { ...location, position, isLoading: false, access: 'granted' };
      getNearbySession().setOrigin(position, location.accuracy);
    }
  }

  function applySessionSnapshot(snapshot: NearbySessionSnapshot) {
    query = snapshot.query;
    nearbyStops = snapshot.nearbyStops;
    mapStops = snapshot.mapStops;
    searchResults = rankStopSearchResults(snapshot.searchResults, snapshot.query, location.position);
    selectedId = snapshot.selectedId;
    previews = snapshot.previews;
    loading = snapshot.loading;
    searching = snapshot.searching;
    error = snapshot.error === 'offline'
      ? (t.nearbyOffline ?? 'Ingen anslutning. Försök igen när du är online.')
      : snapshot.error ? (t.nearbyLoadError ?? t.loadError ?? 'Kunde inte läsa in hållplatser.') : null;
    searchError = snapshot.searchError ? (t.nearbyLoadError ?? t.loadError ?? 'Kunde inte söka hållplatser.') : null;
    boardDepartures = snapshot.board.departures;
    boardLoading = snapshot.board.loading;
    boardRefreshing = snapshot.board.refreshing;
    boardError = snapshot.board.error;
    boardEmptyState = snapshot.board.emptyState;
    boardDiagnostics = snapshot.board.diagnostics;
    boardStopDeviations = currentStopDeviations(snapshot.board.stopDeviations, snapshot.board.stopId ?? '');
    boardExtendedForecast = snapshot.board.extendedForecast;
  }

  function activate() {
    if (utilityActive || preview || !mounted) return;
    utilityActive = true;
    locationUnsubscribe = subscribeToLocation((snapshot) => untrack(() => {
      const acquired = !location.position && Boolean(snapshot.position);
      location = snapshot;
      getNearbySession().setOrigin(snapshot.position, snapshot.accuracy);
      if (acquired) locationAnnouncement = t.nearbyLocationAcquired ?? 'Location found. Nearby stops are now sorted by distance.';
    }));
  }

  function deactivate() {
    if (!utilityActive) return;
    utilityActive = false;
    locationUnsubscribe?.();
    locationUnsubscribe = null;
    getNearbySession().deactivate();
  }

  $effect(() => {
    // Reset departure stop expansions whenever the selected board stop changes.
    boardStop;
    resetBoardDepartureSelection();
  });

  $effect(() => {
    if (!utilityActive || preview) return;
    getNearbySession().activate(view, boardStop);
  });

  onMount(() => {
    mounted = true;
    sessionUnsubscribe = getNearbySession().subscribe(applySessionSnapshot);
    activate();
  });

  $effect.pre(() => {
    // Release the shared session before the home preview's effects reactivate it.
    if (preview) {
      showNetworkMap = false;
      deactivate();
    }
  });

  $effect(() => {
    if (!preview) {
      activate();
      if (settings.locationServicesEnabled) void loadInitialLocation();
    }
  });

  onDestroy(() => {
    deactivate();
    sessionUnsubscribe?.();
    if (!session) getNearbySession().destroy();
  });
</script>

<section
  class="nearby-surface"
  class:viola={settings.design === 'viola'}
  bind:this={surfaceEl}
  aria-label={t.nearby ?? 'Nära dig'}
  aria-hidden={preview ? 'true' : undefined}
  inert={preview}
>
  {#if boardStop}
    <div class="utility-panel board-panel" aria-hidden={preview || view !== 'board' ? 'true' : undefined} inert={preview || view !== 'board'}>
    <StationTopbar
      title={boardStop.name}
      backLabel={t.back ?? 'Tillbaka'}
      onBack={returnToNearby}
      onNetworkMap={() => showNetworkMap = true}
      {onEditToggle}
      {onOpenSettings}
      viola={settings.design === 'viola'}
    />
    <div class="board-content">
      <div class="board-summary">
        <div><span class="summary-label">{t.distance ?? 'Avstånd'}</span><strong>{stopDistance(boardStop) || (t.stopLocation ?? 'Hållplats')}</strong></div>
      </div>
      {#if boardStop.coord}
        <div class="detail-map-shell">
          {#if boardMapError}
            <div class="detail-map-empty"><span>{t.mapUnavailable ?? 'Kartan är inte tillgänglig för den här hållplatsen.'}</span><button type="button" onclick={retryBoardMap}>{t.retry ?? 'Försök igen'}</button></div>
          {:else}
            <svelte:boundary>
              {#key boardMapAttempt}
                <NearbyMap
                  active={!preview && view === 'board'}
                  retainOnDeactivate
                  {location}
                  {boardStop}
                  label={t.nearbyMap ?? 'Karta över hållplatsen'}
                  onFatalError={() => { boardMapError = true; }}
                />
              {/key}
              {#snippet failed(_error, _reset)}
                <div class="detail-map-empty"><span>{t.mapUnavailable ?? 'Kartan är inte tillgänglig för den här hållplatsen.'}</span></div>
              {/snippet}
            </svelte:boundary>
          {/if}
          {#if stopDistance(boardStop)}<div class="map-distance-label"><span>{t.distance ?? 'Avstånd'}</span><strong>{stopDistance(boardStop)}</strong></div>{/if}
        </div>
        <button type="button" class="directions-action" onclick={openDirections}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 19V5M12 5 6 11M12 5l6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>{t.navigateToStop ?? t.openInMaps ?? 'Vägbeskrivning'}</button>
      {:else}
        <div class="detail-map-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z"/><path d="M9 4v13.5M15 6.5V20"/></svg><span>{t.mapUnavailable ?? 'Kartan är inte tillgänglig för den här hållplatsen.'}</span></div>
      {/if}
      {#if boardLoading}
        <div class="departure-list" aria-busy="true">{#each Array(4) as _, i (i)}<div class="departure-skeleton" style={`--i:${i}`} aria-hidden="true"></div>{/each}</div>
      {:else if boardError && boardDepartures.length === 0}
        {#each boardStopDeviations as deviation, index (deviation.id ?? deviation.deviation_id ?? `${boardStop?.id ?? 'stop'}-${index}`)}
          {@const message = deviationMessage(deviation)}
          {#if message}<p class="board-disruption" role="status">{message}</p>{/if}
        {/each}
        <div class="state-panel"><strong>{t.departuresUnavailable ?? 'Avgångar kunde inte läsas in'}</strong><button type="button" onclick={() => void refreshBoard()}>{t.retry ?? 'Försök igen'}</button><details><summary>{boardCopy.details}</summary><button type="button" onclick={copyBoardDiagnostics}>{boardCopyConfirmation ? boardCopy.copied : boardCopy.copy}</button></details></div>
      {:else if boardDepartures.length === 0}
        {#each boardStopDeviations as deviation, index (deviation.id ?? deviation.deviation_id ?? `${boardStop?.id ?? 'stop'}-${index}`)}
          {@const message = deviationMessage(deviation)}
          {#if message}<p class="board-disruption" role="status">{message}</p>{/if}
        {/each}
        <div class="state-panel"><strong>{boardEmptyState === 'invalid' ? boardCopy.invalidData : boardCopy.noDepartures}</strong>{#if boardEmptyState === 'invalid'}<details><summary>{boardCopy.details}</summary><button type="button" onclick={copyBoardDiagnostics}>{boardCopyConfirmation ? boardCopy.copied : boardCopy.copy}</button></details>{/if}</div>
      {:else}
        {#if boardExtendedForecast}<p class="board-status" role="status">{boardCopy.nextService}</p>{/if}
        {#if boardRefreshing || boardError}<div class="board-status" role="status">{boardError ? boardCopy.stale : boardCopy.refreshing} {#if boardError}<button type="button" onclick={() => void refreshBoard()}>{t.retry ?? 'Försök igen'}</button>{/if}</div>{/if}
        {#each boardStopDeviations as deviation, index (deviation.id ?? deviation.deviation_id ?? `${boardStop?.id ?? 'stop'}-${index}`)}
          {@const message = deviationMessage(deviation)}
          {#if message}<p class="board-disruption" role="status">{message}</p>{/if}
        {/each}
        <div class="departure-list" aria-label={t.departures ?? 'Avgångar'}>
          {#each boardDepartures as departure (departure.id)}
            {@const key = `${departure.line}|${departure.directionCode}|${departure.destination}`}
            {@const depStops = boardDepartureStops.get(key)}
            {@const isOpen = boardSelectedDepartureId === departure.id}
            <div class="station-board-panel" class:open={isOpen}>
              <div class="departure-card station-board-departure">
                <StationDepartureCard
                  destination={departure.destination}
                  line={departure.line}
                  transportType={getTransportType(departure.transportMode)}
                  scheduledTime={boardExtendedForecast ? extendedDepartureLabel(departure) : departure.scheduledTime}
                  countdown={departureLabel(departure)}
                  urgencyLabel={departureUrgencyLabel(departure)}
                  countdownColor={departureCountdownColor(departure)}
                  isArrivingNow={departure.minutes <= 0}
                  isSleeping={false}
                  nextDepartureTime={null}
                  interactive={true}
                  isExpanded={isOpen}
                  controls={isOpen ? 'expand up' : undefined}
                  onactivate={() => void toggleBoardDeparture(departure)}
                />
              </div>
              {#if isOpen}
                <div class="board-departure-stops">
                  {#if depStops?.loading}
                    <span class="board-stops-muted">{t.loading ?? 'Laddar'}…</span>
                  {:else if depStops?.names && depStops.names.length > 0}
                    <ol class="board-stop-list">
                      {#each depStops.names as stop, index (stop + index)}
                        <li class:origin={index === 0} class:destination={index === depStops.names.length - 1}>
                          <span class="stop-node" aria-hidden="true"></span>
                          <span>{stop}</span>
                        </li>
                      {/each}
                    </ol>
                  {:else}
                    <span class="board-stops-muted">{t.routeStopsUnavailable ?? 'Avgångens hållplatser är inte tillgängliga just nu.'}</span>
                  {/if}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
    </div>
  {/if}
  <div class="utility-panel nearby-panel" aria-hidden={preview || view !== 'nearby' ? 'true' : undefined} inert={preview || view !== 'nearby'}>
    {#snippet nearbyMapContent(state: { fullscreen: boolean; open: () => void; close: () => void })}
      <div
        class="map-wrap"
        class:nearby-map-fullscreen={state.fullscreen}
        class:map-page={mapPage}
        hidden={mapPage && showNearbyList}
      >
      <svelte:boundary>
        {#key nearbyMapAttempt}
          <NearbyMap
            active={(!preview || prepareMap) && view === 'nearby' && (!mapPage || !showNearbyList)}
            retainOnDeactivate
            {location}
            center={mapPage ? mapCenter : null}
            showLocationMarker={locationEnabled}
            stops={mapMarkers}
            selectedId={mapStop?.id ?? null}
            focusStop={state.fullscreen ? mapFocus : null}
            resetViewToken={mapResetToken}
            markerStyle="icon"
            overviewZoom={mapPage ? 13.5 : 14.2}
            label={t.nearbyMap ?? 'Karta över hållplatser i närheten'}
            locationLabel={t.youAreHere ?? t.nearbyLocationReady ?? 'Du är här'}
            interactionMode={state.fullscreen ? 'fullscreen' : 'embedded'}
            onSelectStop={(stop) => {
              if (!state.fullscreen) state.open();
              selectStopFromMap(stop, state.fullscreen);
            }}
            onLoading={() => { nearbyMapReady = false; }}
            onReady={() => { nearbyMapReady = true; }}
            onFatalError={() => { nearbyMapError = true; }}
          />
        {/key}
        {#snippet failed(_error, _reset)}
          <div class="map-fallback">{t.mapUnavailable ?? 'Kartan är inte tillgänglig. Listan fungerar fortfarande.'}</div>
        {/snippet}
      </svelte:boundary>
      {#if mapPage}
        <header class="map-page-chrome">
          <h1>{t.mapTab}</h1>
          <div class="map-page-actions">
            <button type="button" class="map-tool list-toggle" bind:this={listEntryButton} onclick={() => void switchNearbyList(true)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" stroke-linecap="round"/></svg>{t.mapShowList}
            </button>
            <button type="button" class="map-tool" aria-label={positionLabel} title={positionLabel} onclick={useMapPosition} disabled={location.isLoading}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>
            </button>
          </div>
        </header>
        {#if locationActionMessage}<p class="map-location-message" role="status">{locationActionMessage}</p>{/if}
      {:else if state.fullscreen}
        <div class="nearby-map-tools">
          <button type="button" class="map-tool" data-map-close aria-label={t.minimizeMap} onclick={state.close}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke-linecap="round"/></svg>
          </button>
          <button type="button" class="map-tool" aria-label={t.mapRecenter} onclick={() => { mapResetToken += 1; }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>
          </button>
        </div>
      {:else}
        <button type="button" class="nearby-map-expand" data-map-expand aria-label={t.expandMap ?? 'Förstora kartan'} onclick={state.open}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      {/if}
      <div class:visible={!nearbyMapReady && !nearbyMapError} class="map-skeleton" aria-hidden="true"></div>
      {#if nearbyMapError}<div class="map-fallback"><span>{t.mapUnavailable ?? 'Kartan är inte tillgänglig. Listan fungerar fortfarande.'}</span><button type="button" onclick={retryNearbyMap}>{t.retry ?? 'Försök igen'}</button></div>{/if}
      {#if state.fullscreen}
        <NearbyMapDrawer
          stop={mapStop}
          stops={mapPage ? (query.trim().length >= 2 ? searchResults : locationEnabled && hasLocation ? nearbyStops : []) : displayedStops}
          {mapPage}
          active={!preview && view === 'nearby' && (!mapPage || !showNearbyList)}
          {nearestStop}
          nearestPreview={nearestPreview?.state === 'ready' ? nearestPreview.departures : []}
          {query}
          searching={searching || loading}
          {searchError}
          onQuery={(value) => { query = value; handleSearchInput(); }}
          onPick={(stop) => selectStopFromMap(stop, false)}
          onClear={() => { mapStop = null; mapFocus = null; }}
          formatDistance={stopDistance}
        />
      {/if}
      </div>
    {/snippet}

    {#if mapPage}
      {@render nearbyMapContent({ fullscreen: true, open: () => {}, close: () => {} })}
    {/if}

    <div class="nearby-list-screen" hidden={mapPage && !showNearbyList}>
      <StationTopbar
        title={t.nearbyTitle ?? 'Hållplatser nära dig'}
        backLabel={t.backToPages ?? 'Tillbaka till sidorna'}
        {onBack}
        onNetworkMap={() => showNetworkMap = true}
        {onEditToggle}
        {onOpenSettings}
        viola={mapPage}
      />
      {#if mapPage}
        <div class="list-mode-switch">
          <button type="button" class="map-tool list-toggle" bind:this={mapEntryButton} onclick={() => void switchNearbyList(false)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15" stroke-linejoin="round"/></svg>{t.mapShowMap}
          </button>
        </div>
      {:else if (hasLocation && locationEnabled) || nearbyMapFullscreen}
        <NearbyMapViewport
          label={t.nearbyMap}
          enabled={!preview && view === 'nearby' && hasLocation && locationEnabled}
          bind:fullscreen={nearbyMapFullscreen}
          content={nearbyMapContent}
        />
      {/if}
      <div class="nearby-content">
      <div class="search-wrap">
        <label for="nearby-search">{t.searchStops ?? 'Sök hållplats'}</label>
        <div class="search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5" stroke-linecap="round"/></svg><input id="nearby-search" bind:value={query} oninput={handleSearchInput} placeholder={t.searchPlaceholder ?? 'Sök hållplats'} autocomplete="off" enterkeyhint="search" /></div>
      </div>
      {#if !isSearchMode() && (!locationEnabled || !hasLocation)}
        <div class="location-prompt">
          <div class="prompt-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2" stroke-linecap="round"/></svg></div>
          <div class="prompt-copy"><strong>{location.isLoading ? (t.nearbyLocationSearching ?? 'Hämtar plats...') : locationEnabled ? (t.locationServices ?? 'Platstjänster') : (t.locationPromptTitle ?? 'Hitta hållplatser nära dig')}</strong><span>{locationActionMessage ?? (location.isLoading ? (t.waitingForLocation ?? 'Hämtar position...') : locationEnabled ? (location.access === 'denied' || location.access === 'prompt' ? (t.nearbyStopsPermissionDenied ?? 'Tillåt platsåtkomst i webbläsaren.') : (t.nearbyLocationUnavailable ?? 'Plats ej tillgänglig.')) : (t.locationPromptDesc ?? 'Aktivera plats för att sortera efter avstånd.'))}</span></div>
          {#if !location.isLoading}<button type="button" class="primary-action" onclick={useLocation}>{locationEnabled ? (location.access === 'denied' || location.access === 'prompt' ? (t.nearbyLocationPermission ?? 'Allow location') : (t.nearbyLocationTryAgain ?? 'Try location again')) : (t.locationEnableBtn ?? 'Aktivera plats')}</button>{/if}
        </div>
      {/if}
      {#if searching || loading}
        <div class="station-list" aria-busy="true">{#each Array(4) as _, i (i)}<div class="station-skeleton" style={`--i:${i}`} aria-hidden="true"></div>{/each}</div>
      {:else if searchError || (error && !isSearchMode())}
        <div class="state-panel"><strong>{searchError ?? error}</strong><button type="button" onclick={() => isSearchMode() ? void runSearch() : location.position && void loadNearby(location.position)}>{t.retry ?? 'Försök igen'}</button></div>
      {:else if displayedStops.length === 0 && (isSearchMode() || (hasLocation && locationEnabled))}
        <div class="state-panel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 5.5 10 3l4 2.5L20 3v15.5L14 21l-4-2.5-6 2.5V5.5Z" stroke-linejoin="round"/><path d="M10 3v15.5M14 5.5V21"/></svg><strong>{isSearchMode() ? (t.noStops ?? 'Ingen hållplats hittades') : (t.noNearbyStops ?? 'Inga hållplatser nära dig')}</strong></div>
      {:else}
        <div class="station-section-heading"><h2>{isSearchMode() ? (t.searchStops ?? 'Sökresultat') : (t.nearestStops ?? 'Närmaste hållplatser')}</h2><span>{displayedStops.length}</span></div>
        <div class="station-list">
          {#each displayedStops as stop (stop.id)}
            {@const previewState = previews.get(stop.id) ?? { state: 'loading' }}
            <button type="button" class="station-card" class:selected={selectedId === stop.id} data-stop-id={stop.id} onclick={() => selectStop(stop)}>
              <span class="station-mode" aria-hidden="true">
                {#if primaryStopMode(stop.modes)}<TransportIcon type={getTransportType(primaryStopMode(stop.modes))} size={20} />{:else}<span aria-hidden="true">•</span>{/if}
              </span>
              <span class="station-main"><span class="station-title"><strong>{stop.name}</strong>{#if stopDistance(stop)}<span class="station-meta">{stopDistance(stop)}</span>{/if}</span><span class="station-preview" class:muted={previewState.state !== 'ready'} class:preview-empty={previewState.state === 'empty'} class:preview-unavailable={previewState.state === 'unavailable'}>{#if previewState.state === 'ready'}{#each previewState.departures as departure (departure.id)}<StationDepartureCard variant="preview" destination={departure.destination} line={departure.line} transportType={getTransportType(departure.transportMode)} scheduledTime={departure.scheduledTime} countdown={departureLabel(departure)} countdownColor={departureCountdownColor(departure)} />{/each}{:else if previewState.state === 'loading'}<i class="preview-skeleton"></i><i class="preview-skeleton"></i><i class="preview-skeleton"></i>{:else if previewState.state === 'empty'}{t.noDeparturesAvailable ?? 'Inga kommande avgångar'}{:else}{t.departuresUnavailable ?? 'Avgångar kunde inte läsas in'}{/if}</span></span>
              <svg class="station-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 18 6-6-6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          {/each}
        </div>
      {/if}
      </div>
    </div>
  </div>
</section>

<p class="sr-only" aria-live="polite">{locationAnnouncement}</p>

<MapViewer isOpen={showNetworkMap} onOpen={() => showNetworkMap = true} onClose={() => showNetworkMap = false} mapSrc={import.meta.env.BASE_URL + 'SL_railway_map.svg'} />

<style>
  .nearby-surface { position: relative; height: 100%; min-height: 100%; overflow: visible; background: var(--bg); color: var(--text); }
  .utility-panel { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--bg); }
  .board-panel { transform: translate3d(100%, 0, 0); }
  .map-wrap { position: relative; height: clamp(176px, 23dvh, 240px); flex: 0 0 auto; overflow: hidden; background: var(--surface-emphasis); --map-control-safe-top: env(safe-area-inset-top, 0px); }
  .map-wrap.nearby-map-fullscreen { position: absolute; inset: 0; width: auto; height: auto; min-height: 0; max-height: none; border: 0; border-radius: 0; box-shadow: none; }
  .nearby-list-screen { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .nearby-list-screen[hidden], .map-wrap[hidden] { display: none; }
  .map-page-chrome {
    position: absolute;
    top: 0; right: 0; left: 0; z-index: 6;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: calc(12px + var(--map-control-safe-top)) max(12px, env(safe-area-inset-right, 0px)) 0 max(12px, env(safe-area-inset-left, 0px));
    pointer-events: none;
  }
  .map-wrap.map-page:has(:global(.map-drawer.searching)) .map-page-chrome { visibility: hidden; }
  .map-page-chrome h1, .map-page-actions { pointer-events: auto; }
  .map-page-chrome h1 { margin: 0; padding: 8px 13px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text); font-size: 15px; line-height: 1.3; }
  .map-page-actions { display: flex; flex: 0 0 auto; align-items: center; gap: 8px; }
  .map-tool.list-toggle { display: inline-flex; gap: 7px; align-items: center; justify-content: center; width: auto; min-width: 44px; padding: 0 12px; border-radius: 999px; font: inherit; font-size: 13px; font-weight: 700; }
  .map-tool.list-toggle svg { width: 18px; height: 18px; }
  .list-mode-switch { display: flex; justify-content: flex-end; padding: 8px 16px 0; }
  .map-location-message { position: absolute; z-index: 5; top: calc(64px + var(--map-control-safe-top)); right: 12px; max-width: min(250px, calc(100% - 24px)); margin: 0; padding: 8px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); font-size: 13px; }
  .map-page.nearby-map-fullscreen :global(.maplibregl-ctrl-bottom-right) { top: calc(62px + var(--map-control-safe-top)); }
  .map-wrap.map-page :global(.nearby-user-marker-label) { display: none; }
  .map-page.nearby-map-fullscreen .map-fallback { top: calc(94px + var(--map-control-safe-top)); }
  .nearby-map-expand, .nearby-map-tools { position: absolute; z-index: 5; right: max(12px, env(safe-area-inset-right, 0px)); }
  .nearby-map-expand { top: 12px; }
  .nearby-map-tools { top: calc(12px + var(--map-control-safe-top)); display: grid; gap: 8px; }
  .map-tool { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid var(--border); background: var(--surface); color: var(--text); box-shadow: 0 2px 8px var(--shadow-tint); cursor: pointer; }
  .map-tool svg { width: 20px; height: 20px; }
  .map-tool:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); }
  .nearby-map-fullscreen .map-fallback { inset: calc(66px + var(--map-control-safe-top)) 65px auto 12px; z-index: 2; }
  .nearby-map-fullscreen :global(.maplibregl-ctrl-bottom-right) { bottom: auto; right: auto; top: calc(12px + var(--map-control-safe-top)); left: max(12px, env(safe-area-inset-left, 0px)); }
  .nearby-map-fullscreen :global(.maplibregl-ctrl-attrib.maplibregl-compact) { float: left; }
  .nearby-map-expand { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 8px; background: var(--text); color: var(--surface); cursor: pointer; }
  .nearby-map-expand:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: 2px; }
  .nearby-map-expand svg { width: 20px; height: 20px; }
  .map-skeleton { position: absolute; inset: 0; z-index: 1; background: var(--surface-emphasis); opacity: 0; pointer-events: none; transition: opacity 150ms ease; }.map-skeleton.visible { opacity: 1; }
  .map-fallback { position: absolute; inset: auto 12px 12px; display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); font-size: 12px; }.map-fallback button { justify-self: start; min-height: 44px; padding: 0 12px; border: 0; border-radius: 8px; background: var(--accent); color: var(--text-on-accent); font: inherit; font-weight: 700; }
  .nearby-content, .board-content { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; touch-action: pan-y pinch-zoom; padding-bottom: calc(18px + env(safe-area-inset-bottom)); }
  :global(html[data-design='viola']) :is(.nearby-content, .board-content) {
    padding-bottom: var(--dock-content-inset);
    scroll-padding-bottom: var(--dock-content-inset);
  }
  .nearby-content::-webkit-scrollbar, .board-content::-webkit-scrollbar { display: none; }
  .search-wrap { padding: 12px 16px 8px; }.search-wrap label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .search-field { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 13px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }.search-field svg { width: 19px; height: 19px; flex: 0 0 19px; color: var(--text-secondary); }.search-field input { width: 100%; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--text); font: inherit; font-size: 16px; }
  .location-prompt { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 10px; align-items: center; margin: 0 16px 10px; padding: 11px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }.prompt-icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; background: var(--accent-subtle); color: var(--accent); }.prompt-icon svg { width: 20px; height: 20px; }.prompt-copy { display: grid; gap: 2px; min-width: 0; }.prompt-copy strong { font-size: 13px; }.prompt-copy span { color: var(--text-secondary); font-size: 12px; line-height: 1.3; }.primary-action { grid-column: 2; justify-self: start; min-height: 44px; padding: 0 12px; border: 0; border-radius: 12px; background: var(--accent); color: var(--text-on-accent); font-size: 13px; font-weight: 700; }
  .station-section-heading { display: flex; align-items: center; gap: 7px; padding: 16px 16px 8px; }.station-section-heading h2 { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -.02em; }.station-section-heading span { color: var(--text-secondary); font-size: 13px; font-variant-numeric: tabular-nums; }
  .station-list { display: grid; gap: 2px; padding: 0 16px; }.departure-list { display: grid; gap: 8px; padding: 0 16px; }.station-card, .departure-card { display: grid; grid-template-columns: 32px minmax(0, 1fr) 18px; gap: 10px; align-items: start; width: 100%; min-height: 0; padding: 12px 0; border: 0; border-radius: 0; background: transparent; color: var(--text); text-align: left; }.station-card { cursor: pointer; transition: background-color 120ms ease-out, transform 120ms ease-out; -webkit-tap-highlight-color: transparent; }.station-mode { display: grid; place-items: center; width: 28px; height: 28px; margin-top: 2px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-emphasis); color: var(--text); }.station-main { display: grid; gap: 7px; min-width: 0; }.station-title { display: flex; align-items: baseline; gap: 7px; min-width: 0; }.station-main strong { overflow: hidden; color: var(--text); font-size: 17px; font-weight: 720; letter-spacing: -.025em; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }.station-main .station-meta { flex: 0 0 auto; color: var(--text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }.station-main .station-preview { display: grid; grid-template-rows: repeat(2, 29px); min-width: 0; min-height: 58px; overflow: hidden; border-radius: 10px; background: var(--surface-emphasis); color: var(--text); }.station-main .station-preview :global(.departure-preview) { height: 29px; padding: 0 9px; border-top-color: var(--border); }.station-main .station-preview :global(.departure-preview:first-child) { border-top: 0; }.station-main .station-preview :global(.preview-line) { min-width: 23px; height: 19px; padding: 0 4px; border-radius: 6px; background: var(--surface); color: var(--text); font-size: 10px; }.station-main .station-preview :global(.preview-destination) { color: var(--text-secondary); font-size: 12px; font-weight: 650; }.station-main .station-preview :global(.preview-countdown) { color: var(--text); font-size: 13px; }.station-main .muted { color: var(--text-muted); }.preview-skeleton { display: block; width: min(150px, 72%); height: 7px; margin-left: 10px; align-self: center; border-radius: var(--radius-full); background: var(--surface); }.station-chevron { width: 18px; height: 18px; margin-top: 6px; color: var(--text-muted); }
  .state-panel, .detail-map-empty { display: grid; place-items: center; gap: 8px; margin: 8px 16px; padding: 24px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text-secondary); text-align: center; }.state-panel strong { color: var(--text); font-size: 15px; }.state-panel button, .detail-map-empty button { min-height: 44px; padding: 0 13px; border: 0; border-radius: 12px; background: var(--accent); color: var(--text-on-accent); font-weight: 700; }.state-panel svg, .detail-map-empty svg { width: 24px; height: 24px; }
  .state-panel details { max-width: 100%; color: var(--text-secondary); font-size: 12px; }.state-panel summary { cursor: pointer; }.state-panel details button { margin-top: 8px; }
  .board-status { margin: 0 16px 8px; color: var(--text-secondary); font-size: 12px; }.board-status button { min-height: 32px; margin-left: 8px; padding: 0 9px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); font: inherit; font-weight: 700; }.board-disruption { margin: 0 16px 8px; padding: 9px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-hover); color: var(--text-secondary); font-size: 12px; }
  .board-summary { display: flex; align-items: end; gap: 18px; flex: 0 0 auto; padding: 14px 16px 10px; }.board-summary > div { display: grid; gap: 3px; }.summary-label { color: var(--text-secondary); font-size: 12px; }.board-summary strong { font-size: 15px; }.detail-map-shell { position: relative; height: clamp(180px, 24dvh, 240px); min-height: 180px; flex: 0 0 clamp(180px, 24dvh, 240px); margin: 0 16px 14px; overflow: hidden; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-emphasis); }.map-distance-label { position: absolute; left: 10px; bottom: 10px; display: flex; align-items: center; gap: 7px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text-secondary); font-size: 12px; }.map-distance-label strong { color: var(--text); font-size: 12px; }
  .station-board-departure { display: block; min-height: 0; padding: 0; overflow: hidden; }.departure-skeleton, .station-skeleton { min-height: 68px; border: 1px solid var(--border); border-radius: 12px; background: linear-gradient(90deg, var(--bg), var(--surface), var(--bg)); animation: nearby-shimmer 1.3s ease-in-out infinite; animation-delay: calc(var(--i) * 80ms); }.departure-skeleton { min-height: 110px; }
  .station-board-panel { margin: 0 16px 8px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }.station-board-panel .departure-card { border: 0; border-radius: 0; }
  .board-departure-stops { padding: 8px 14px 12px; border-top: 1px solid var(--border); justify-items: start; }.board-stops-muted { display: block; padding: 4px 0; color: var(--text-muted); font-size: 12px; }
  .board-stop-list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }.board-stop-list li { display: grid; grid-template-columns: 15px minmax(0, 1fr); gap: 8px; align-items: center; min-height: 32px; color: var(--text-secondary); font-size: 13px; line-height: 1.2; }.board-stop-list li.origin, .board-stop-list li.destination { color: var(--text); font-weight: 700; }
  .board-stop-list .stop-node { justify-self: center; width: 7px; height: 7px; border: 1.5px solid var(--border-strong); border-radius: 50%; background: var(--surface); }.board-stop-list li.origin .stop-node, .board-stop-list li.destination .stop-node { width: 9px; height: 9px; border-color: var(--accent); background: var(--accent); }
  .directions-action { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; margin: 0 16px 14px; padding: 0 13px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text); font-size: 13px; font-weight: 700; }.directions-action svg { width: 17px; height: 17px; color: #2563EB; }
  .station-card:active, .nearby-map-expand:active { background: var(--surface-hover); }.station-card:active { transform: scale(.99); }
  @media (hover: hover) and (pointer: fine) { .station-card:hover { background: var(--surface-emphasis); } }
  .board-disruption { border: 1px solid var(--border-strong); border-radius: 8px; }
  .station-main .station-preview { font-variant-numeric: tabular-nums; }
  .board-content > .departure-list { order: 2; }.board-content > .detail-map-shell { order: 3; }.board-content > .directions-action { order: 4; }
  @keyframes nearby-shimmer { 50% { opacity: .45; } }
  @media (prefers-reduced-motion: reduce) { .departure-skeleton, .station-skeleton { animation: none; opacity: .7; } }
  @media (prefers-reduced-motion: reduce) { .map-skeleton { transition: none; } }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Viola extends the shared layout without changing Classic. */
  .nearby-surface.viola {
    font-family: 'Viola', sans-serif;
.map-wrap:not(.nearby-map-fullscreen) { position: relative; height: clamp(220px, 34dvh, 300px); flex: 0 0 auto; overflow: hidden; border: 1px solid color-mix(in srgb, var(--border) 72%, transparent); border-radius: 24px; background: color-mix(in srgb, var(--surface-emphasis) 86%, #8f5a3a); box-shadow: 0 8px 24px var(--shadow-tint); --map-control-safe-top: env(safe-area-inset-top, 0px); }
.nearby-map-expand { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 14px; background: var(--surface-elevated); color: var(--accent); box-shadow: 0 3px 12px var(--shadow-tint); cursor: pointer; }
.map-skeleton { position: absolute; inset: 0; z-index: 1; background: color-mix(in srgb, var(--surface-emphasis) 86%, #8f5a3a); opacity: 0; pointer-events: none; transition: opacity 150ms ease; }
.station-list { display: grid; gap: 9px; padding: 0 16px 100px; }
.departure-list { display: grid; gap: 8px; padding: 0 16px 100px; }
.station-card, .departure-card { display: grid; grid-template-columns: 32px minmax(0, 1fr) 18px; gap: 10px; align-items: start; width: 100%; min-height: 0; padding: 12px; border: 1px solid var(--border-subtle); border-radius: 20px; background: var(--surface); color: var(--text); text-align: left; box-shadow: 0 3px 12px var(--shadow-tint); }
.station-card.selected { border-color: var(--accent); background: color-mix(in srgb, var(--surface) 88%, var(--accent)); }
.station-mode { display: grid; place-items: center; width: 28px; height: 28px; margin-top: 1px; color: var(--accent); }
.station-main .station-preview { display: grid; grid-template-rows: repeat(3, 31px); min-width: 0; min-height: 93px; overflow: hidden; background: transparent; color: var(--text); }
.station-main .station-preview :global(.departure-preview) { height: 31px; padding: 0 8px; border-top-color: color-mix(in srgb, var(--border) 70%, transparent); }
.station-main .station-preview :global(.preview-line) { min-width: 25px; height: 21px; padding: 0 5px; border-radius: 7px; background: color-mix(in srgb, var(--accent) 14%, var(--surface)); color: var(--accent); font-size: 11px; }
.station-main .station-preview :global(.preview-destination) { color: var(--text-secondary); font-size: 12px; font-weight: 600; }
.station-main .station-preview.preview-empty, .station-main .station-preview.preview-unavailable { display: block; min-height: 0; padding: 9px 10px; color: var(--text-secondary); font-size: 12px; line-height: 1.35; }
.preview-skeleton { display: block; width: min(150px, 72%); height: 7px; margin-left: 10px; align-self: center; border-radius: var(--radius-full); background: var(--surface-emphasis); }
  }
</style>
