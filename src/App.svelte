<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte';
  import { on } from 'svelte/events';
  import gsap from 'gsap';
  import { getActivePage, getActivePageId, getPages, setActivePage as pageSetActivePage, createPage, addSegment as storeAddSegment, updateSegment, moveSegment, removeSegmentWithSnapshot, restoreSegment, type RemovedSegmentSnapshot } from './stores/pageStore.svelte';
  import { parseShareHash, intentFromJourney, type ShareIntent } from './lib/shareModel';
  import { departureStore } from './stores/departureStore.svelte';
  import { deviationStore } from './stores/deviationStore.svelte';
  import { getSettings } from './stores/settingsStore.svelte';
  import { start as timeOfDayStart, stop as timeOfDayStop } from './lib/stores/timeOfDay.svelte';
  import { journeyShareData } from './lib/journeyShareData';
  import { shareIntent, copyShareLink } from './services/shareLink';
  import { applyTheme, resolveTheme } from './themes';
  import { initializeCacheLifecycle, stopCacheLifecycle } from './lib/cacheLifecycle';
  import { getT, getLocale, resolveLocale, setLocale } from './stores/localeStore.svelte';
  import { subscribeToPlatformLifecycle } from './lib/platform';

  let t = $derived(getT());
  let locale = $derived(getLocale());
  import { transitService } from './providers/init';
  import type { Page, Segment, Stop, TransportType, SegmentDirection } from './types/page';
  import type { DepartureDetail as DepartureDetailModel, DepartureTrigger } from './types/departureDetail';
  import type { TransitStopSearchResult } from './providers/types';
  import { DEFAULT_JOURNEY_ROUTE_TYPE } from './services/journeyService';
  

  import SegmentDepartures from './components/SegmentDepartures.svelte';
  import ErrorBoundary from './components/ErrorBoundary.svelte';
  import UpdateBanner from './components/UpdateBanner.svelte';
  import ReleaseNotes from './components/ReleaseNotes.svelte';
  import { hasSeenRelease, markReleaseSeen } from './lib/releases';
  import Snackbar from './components/Snackbar.svelte';
  import SurfaceControl from './components/SurfaceControl.svelte';
  import Sheet from './components/Sheet.svelte';
  import StationTopbar from './components/StationTopbar.svelte';
  import MapViewer from './components/MapViewer.svelte';
  import DeferredSurface from './components/DeferredSurface.svelte';
  import type { SavedCardActionId } from './lib/savedCardActions';
  import type { Journey } from './types/journey';
  import {
    isCurrentSavedJourney,
    reduceSavedJourneyAction,
    resolveSavedJourneyRefreshes,
    type SavedJourneyAction,
  } from './lib/savedJourneyLifecycle';
  import type { Departure } from './stores/departureStore.svelte';
  import type { SegmentHealth, StationAlert } from './types/deviation';
  import { plusIcon, settingsGear } from './icons/departureIcons';
  import {
    pageSwipeIntent,
    recentVelocity,
    shouldCompletePageSwipe,
    type PageSwipeIntent,
    type PageSwipeSample,
  } from './lib/pageSwipe';
  import {
    buildDeckDestinations,
    deckDestinationIndex,
    parseDeckHistory,
    serializeDeckHistory,
    type DeckDestination,
  } from './lib/deckNavigation';
  import { createNavigationDeck, type DeckCommit } from './lib/navigationDeck';
  import { createNearbySession } from './services/nearbySession';
  import { createPageActivation } from './services/pageActivation';

  const logoPath = import.meta.env.BASE_URL + 'logosvg.svg';

  let editing = $state(false);
  let editorRequested = $state(false);
  let editorMapOpen = $state(false);
  let settingsRequested = $state(false);
  let tripDetail = $state<{ detail: DepartureDetailModel; trigger: DepartureTrigger } | null>(null);
  const openTripDetail = (detail: DepartureDetailModel, trigger: DepartureTrigger) => { tripDetail = { detail, trigger }; };
  const closeTripDetail = () => { tripDetail = null; };
  let showSettings = $state(false);
  let releaseNotesMode = $state<'latest' | 'history' | null>(null);
  function closeReleaseNotes() {
    markReleaseSeen();
    releaseNotesMode = null;
  }
  async function openReleaseHistory() {
    closeSettingsPanel();
    await tick();
    releaseNotesMode = 'history';
  }
  let showQuickAdd = $state(false);
  let quickAddPresenting = $state(false);
  let quickAddIntent = $state<'journey' | null>(null);
  let editingSegment = $state<Segment | null>(null);
  let editingSegmentPageId = $state<string | null>(null);
  let snackbar = $state<{ message: string; snapshot?: RemovedSegmentSnapshot } | null>(null);
  let snackbarClosing = $state(false);
  let snackbarTimer: ReturnType<typeof setTimeout> | null = null;
  let snackbarCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let quickAddHandleDragging = $state(false);
  let quickAddHandleStartY = $state(0);
  let quickAddDragOffset = $state(0);
  let journeyRefreshInterval: ReturnType<typeof setInterval> | null = null;
  const journeyRefreshInFlight = new Set<string>();
  const journeyRefreshPendingForce = new Set<string>();
  let journeyRefreshPageId: string | null = null;


  let siteLookupError = $state<string | null>(null);
  let swipeStartX = 0;
  let swipeStartY = 0;
  let scrollContainer = $state<HTMLElement | null>(null);
  let currentRequestId = $state<string | null>(null);
  let previousPageId = $state<string | null>(null);
  let appVisible = $state(true);
  let appOnline = $state(true);
  let offlinePage: Page | null = null;
  type ExtraTab = 'journeys' | 'discover';
  type DiscoverContext = { label: string; lat: number; lon: number };
  let extraTab = $state<ExtraTab | null>(null);
  let journeysOpened = $state(false);
  let discoverOpened = $state(false);
  let discoverContext = $state<DiscoverContext | null>(null);
  let focusedJourneyId = $state<string | null>(null);
  let journeyScrollEl = $state<HTMLElement>();
  let discoverScrollEl = $state<HTMLElement>();

  let warningBannerEl = $state<HTMLDivElement | undefined>();
  const pageActivation = createPageActivation({
    async start(page: Page, generation: number) {
      const clearFirst = previousPageId !== page.id;
      const requestId = `page-${page.id}-${generation}-${Date.now()}`;
      currentRequestId = requestId;
      previousPageId = page.id;
      await startDeparturesForPage(page.segments, clearFirst, requestId);
      if (!pageActivation.isCurrent(generation)) return;
      await startDisruptionsForPage(page.segments);
    },
    stop() {
      departureStore.stopAutoRefresh();
      deviationStore.stopAutoRefresh();
    },
    async refresh(page: Page, generation: number) {
      await startDeparturesForPage(page.segments, false, currentRequestId);
      if (!pageActivation.isCurrent(generation)) return;
      await refreshDisruptions(page.segments, { force: true });
    },
    onError() {},
  });

  // Pull-to-refresh state
  const PULL_THRESHOLD = 64;
  const PULL_MAX = 90;
  let pullDistance = $state(0);
  let isRefreshing = $state(false);
  let pullTriggered = false;
  const PAGE_INDICATOR_DURATION = 1400;
  let pageIndicatorVisible = $state(false);
  let pageIndicatorTimer: ReturnType<typeof setTimeout> | null = null;
  let nearbyViewportEl = $state<HTMLElement | null>(null);
  let mainEl = $state<HTMLElement | null>(null);
  // PTR icon spring entrance
  let ptrSpinnerEl = $state<HTMLDivElement | undefined>();
  let ptrIconEl = $state<SVGSVGElement | undefined>();
  // Interruptible page deck
  let isTransitioning = $state(false);
  let pageSwipeDragging = $state(false);
  let pageSwipeSettling = $state(false);
  let deckWidth = 390;
  let deckPresentation = $state(0);
  let deckController: ReturnType<typeof createNavigationDeck> | null = null;
  let touchIdentifier: number | null = null;
  let touchIntent: PageSwipeIntent = 'pending';
  let editorSwipe = false;
  let editorSwipeSamples: PageSwipeSample[] = [];
  let suppressNextClick = false;
  let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;
  const deckSlotElements = new Map<string, HTMLElement>();

  let page = $derived(getActivePage());
  let pages = $derived(getPages());
  let activePageId = $derived(getActivePageId());
  let hasNoRoutes = $derived(!pages || pages.length === 0);
  let settings = $derived(getSettings());
  let violaEditorOpen = $derived(settings.design === 'viola' && editing);
  let departures = $state<Map<string, Departure[]>>(new Map());
  let deviationHealthBySegment = $state<Map<string, SegmentHealth>>(new Map());
  let deviationStationAlerts = $state<StationAlert[]>([]);
  let startupReady = $state(false);
  let utilityView = $state<'pages' | 'nearby' | 'board'>('pages');
  let retainedBoardStop = $state<TransitStopSearchResult | null>(null);
  const nearbySession = createNearbySession({
    transit: transitService,
    clock: {
      now: () => performance.now(),
      setTimeout: (callback, delay) => window.setTimeout(callback, delay),
      clearTimeout: (handle) => window.clearTimeout(handle),
      setInterval: (callback, delay) => window.setInterval(callback, delay),
      clearInterval: (handle) => window.clearInterval(handle),
    },
  });
  let nearbySurfaceModule: Promise<typeof import('./components/NearbySurface.svelte')> | null = null;
  let nearbySurfaceAttempt = $state(0);
  let nearbyVisited = $state(false);
  let openMapRequest = $state(0);
  let showNearby = $derived(utilityView !== 'pages');
  let activeJourneySegment = $derived.by(() => pages.flatMap(p => p.segments)
    .filter(segment => segment.journeyMeta?.status === 'active')
    .sort((a, b) => (b.journeyMeta?.updatedAt ?? 0) - (a.journeyMeta?.updatedAt ?? 0))[0] ?? null);
  let discoverResolvedDestination = $state<{ journeyKey: string; area: DiscoverContext } | null>(null);
  const journeyDestinationKey = $derived(activeJourneySegment?.journeyMeta
    ? activeJourneySegment.id + ':' + activeJourneySegment.journeyMeta.destLabel : null);
  let discoverJourneyDestination = $derived.by((): DiscoverContext | null => {
    const meta = activeJourneySegment?.journeyMeta;
    const coord = meta?.query?.destinationCoord ?? activeJourneySegment?.toStop.coord;
    if (meta && coord) return { label: meta.destLabel, lat: coord[0], lon: coord[1] };
    return discoverResolvedDestination?.journeyKey === journeyDestinationKey ? discoverResolvedDestination?.area ?? null : null;
  });
  $effect(() => {
    const key = journeyDestinationKey;
    const label = activeJourneySegment?.journeyMeta?.destLabel;
    const savedId = activeJourneySegment?.toStop.siteId;
    if (extraTab !== 'discover' || !key || !label || discoverJourneyDestination) return;
    const controller = new AbortController();
    const canonical = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('sv-SE');
    void transitService.searchStops(label, controller.signal).then(results => {
      if (controller.signal.aborted) return;
      const matches = results.filter(item => canonical(item.name) === canonical(label) && item.coord);
      const stop = matches.find(item => savedId && item.id.split(':').at(-1) === savedId)
        ?? (matches.length === 1 ? matches[0] : null);
      if (stop?.coord) discoverResolvedDestination = { journeyKey: key, area: { label, lat: stop.coord[0], lon: stop.coord[1] } };
    }).catch(() => {});
    return () => controller.abort();
  });
  const loadJourneys = () => import('./components/JourneysPage.svelte');
  const loadDiscover = () => import('./components/DiscoverPage.svelte');
  let deckDestinations = $derived(buildDeckDestinations(
    pages.length ? pages.map((candidate) => candidate.id) : [''],
    retainedBoardStop?.id ?? null,
  ));
  let deckPageSlots = $derived.by(() => {
    const committed = pagePosition(activePageId ?? '');
    const positions = new Set([Math.floor(deckPresentation), Math.ceil(deckPresentation), committed]);
    return [...positions]
      .filter((position) => position >= 0 && position < pages.length)
      .map((position) => ({
        page: pages[position],
        relative: position - deckPresentation,
        active: !extraTab && utilityView === 'pages' && pages[position].id === activePageId,
      }));
  });
  let nearbyMounted = $derived(nearbyVisited || showNearby || (
    Math.floor(deckPresentation) === getPages().length - 1
    && (pageSwipeDragging || pageSwipeSettling)
  ));

  $effect(() => {
    const destinations = deckDestinations;
    deckController?.update(destinations, measureDeckWidth());
  });

  function loadNearbySurface() {
    if (!nearbySurfaceModule) {
      nearbySurfaceModule = import('./components/NearbySurface.svelte').catch((error) => {
        nearbySurfaceModule = null;
        throw error;
      });
    }
    return nearbySurfaceModule;
  }

  function retryNearbySurface() {
    nearbySurfaceModule = null;
    nearbySurfaceAttempt += 1;
  }

  $effect(() => {
    if (!startupReady || activePageId !== pages.at(-1)?.id || nearbySurfaceModule) return;
    const warm = () => { void loadNearbySurface().catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 1_500 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warm, 300);
    return () => window.clearTimeout(timer);
  });

  type DepartureSegmentInput = {
    siteId: string;
    stopName: string;
    line: string;
    direction_code: number;
    destId?: string;
  };

  function buildDepartureInputs(segments: Segment[]): DepartureSegmentInput[] {
    return segments
      .filter((s) => !s.journeyMeta)
      .map((segment) => ({
        siteId: segment.fromStop.siteId || segment.toStop.siteId || '',
        stopName: segment.fromStop.name || segment.toStop.name || '',
        line: segment.line,
        direction_code: segment.direction?.code ?? 0,
        destId: segment.toStop.siteId || undefined
      }));
  }

  function toDepartureStoreArgs(inputs: DepartureSegmentInput[]) {
    const readyInputs = inputs.filter((input): input is DepartureSegmentInput => Boolean(input.siteId));
    return {
      requests: readyInputs.map((input) => ({
        siteId: input.siteId,
        stopName: input.stopName,
        line: input.line,
        direction_code: input.direction_code,
        destId: input.destId,
      })),
    };
  }

  async function resolveMissingSiteIds(inputs: DepartureSegmentInput[]): Promise<DepartureSegmentInput[]> {
    let hadError = false;
    const resolved: DepartureSegmentInput[] = [];

    for (const input of inputs) {
      if (input.siteId || !input.stopName) {
        resolved.push(input);
        continue;
      }

      try {
        const entityId = await transitService.resolveStopId(input.stopName);
        const siteId = entityId ? (entityId.includes(':') ? entityId.split(':')[1] : entityId) : '';
        if (!siteId) hadError = true;
        resolved.push({ ...input, siteId });
      } catch {
        hadError = true;
        resolved.push(input);
      }
    }

    siteLookupError = hadError ? t.someStopsNotFound : null;
    return resolved;
  }

  async function startDisruptionsForPage(segments: Segment[]) {
    if (!settings.disruptionAlertsEnabled) return;
    const preferredLanguage = resolveLocale(settings.language ?? 'auto');
    await deviationStore.startAutoRefresh(
      segments,
      preferredLanguage,
      settings.disruptionSeverityThreshold
    );
  }

  async function refreshDisruptions(segments: Segment[], opts?: { force?: boolean }) {
    if (!settings.disruptionAlertsEnabled) return;
    const preferredLanguage = resolveLocale(settings.language ?? 'auto');
    await deviationStore.refresh(segments, preferredLanguage, settings.disruptionSeverityThreshold, opts);
  }

  async function startDeparturesForPage(
    segments: Segment[],
    clearFirst = false,
    requestId: string | null = null,
  ) {
    const inputs = await resolveMissingSiteIds(buildDepartureInputs(segments));
    if (requestId && requestId !== currentRequestId) return;
    const { requests } = toDepartureStoreArgs(inputs);

    if (requests.length === 0) return;

    departureStore.startAutoRefresh(
      requests,
      settings.refreshInterval || 30000,
      clearFirst,
      requestId
    );
    startDisruptionsForPage(segments);
  }

  $effect(() => {
    const s = getSettings();
    const preference = s.theme ?? 'system';
    const design = s.design;
    const media = typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    const updateTheme = () => applyTheme(resolveTheme(preference, media?.matches ?? false), design);

    updateTheme();
    if (media && preference === 'system') {
      media.addEventListener('change', updateTheme);
      return () => media.removeEventListener('change', updateTheme);
    }
  });

  $effect(() => {
    const s = getSettings();
    const resolved = resolveLocale(s.language ?? 'auto');
    setLocale(resolved);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = resolved;
    }
  });

  $effect(() => {
    if (!startupReady) return;
    const currentPage = getActivePage();
    const destination = activeDeckDestination();
    const paused = !appVisible || !appOnline || editing || showSettings || showQuickAdd || Boolean(extraTab);
    pageActivation.setPaused(paused);
    pageActivation.setDestination(destination, destination.kind === 'page' ? currentPage : null);
    // Offline activation still needs one cache read; polling remains paused.
    if (!appOnline && appVisible && destination.kind === 'page' && currentPage && offlinePage !== currentPage) {
      offlinePage = currentPage;
      const clearFirst = previousPageId !== currentPage.id;
      previousPageId = currentPage.id;
      const requestId = `offline-${currentPage.id}-${Date.now()}`;
      currentRequestId = requestId;
      const { requests } = toDepartureStoreArgs(buildDepartureInputs(currentPage.segments));
      void departureStore.refresh(requests, clearFirst, requestId);
    } else if (appOnline) {
      offlinePage = null;
    }
    if (destination.kind === 'page' && currentPage && journeyRefreshPageId !== currentPage.id) {
      journeyRefreshPageId = currentPage.id;
      void refreshSavedJourneys(currentPage, true);
    }
  });

  async function loadDepartures(clearFirst = false) {
    const currentPage = getActivePage();
    if (currentPage && currentPage.segments.length > 0) {
      // Only create new request ID if page changed, otherwise reuse existing
      if (currentPage.id !== previousPageId) {
        previousPageId = currentPage.id;
        const newRequestId = `page-${currentPage.id}-manual-${Date.now()}`;
        currentRequestId = newRequestId;
      }
      
      await startDeparturesForPage(currentPage.segments, clearFirst, currentRequestId);
    } else {
      if (import.meta.env.DEV) console.log(`[App] loadDepartures: No segments for page ${currentPage?.id}`);
    }
  }

  function handleQuickAdd(
    line: string, lineName: string, direction: SegmentDirection,
    fromStop: Stop, toStop: Stop, transportType: TransportType
  ) {
    const p = getActivePage();
    if (!p) return;
    if (editingSegment && editingSegmentPageId) {
      const sameDirection = editingSegment.direction.code === direction.code && editingSegment.line === line;
      const ok = updateSegment(editingSegmentPageId, editingSegment.id, {
        line,
        lineName,
        direction: sameDirection ? { ...editingSegment.direction, destination: direction.destination } : direction,
        fromStop,
        toStop: sameDirection ? editingSegment.toStop : toStop,
        transportType,
      });
      if (!ok) {
        showSnackbar(t.actionFailed ?? 'The change could not be saved. Try again.');
        return false;
      }
      closeQuickAdd();
      void loadDepartures(true);
      return true;
    }
    storeAddSegment(p.id, { line, lineName, direction, fromStop, toStop, transportType });
    closeQuickAdd();
    void loadDepartures(true);
    return true;
  }

  function handleJourneySelect(journey: Journey) {
    const p = getActivePage();
    if (!p) return;

    const firstLeg = journey.legs[0];
    if (!firstLeg) return;

    const nextSegment = {
      line: firstLeg.line,
      lineName: firstLeg.lineName,
      direction: {
        code: firstLeg.directionCode,
        destination: journey.destLabel,
        stopPointId: '',
      },
      fromStop: {
        id: '',
        name: journey.originLabel,
        siteId: firstLeg.originSiteId ?? '',
        coord: journey.query?.originCoord,
      },
      toStop: {
        id: '',
        name: journey.destLabel,
        siteId: journey.legs.at(-1)?.destSiteId ?? '',
        coord: journey.query?.destinationCoord,
      },
      transportType: firstLeg.transportType,
      travelTimeMinutes: journey.totalDurationMin,
      journeyMeta: {
        journeyId: journey.id,
        originLabel: journey.originLabel,
        destLabel: journey.destLabel,
        query: journey.query ?? {
          origin: journey.originLabel,
          destination: journey.destLabel,
          routeType: DEFAULT_JOURNEY_ROUTE_TYPE,
        },
        status: editingSegment?.journeyMeta?.status ?? 'planned',
        totalDurationMin: journey.totalDurationMin,
        transfers: journey.transfers,
        departureTime: journey.departureTime,
        arrivalTime: journey.arrivalTime,
        connections: journey.connections,
        updatedAt: Date.now(),
        legs: journey.legs,
      },
    };
    if (editingSegment && editingSegmentPageId) {
      const existingMeta = editingSegment.journeyMeta;
      const ok = updateSegment(editingSegmentPageId, editingSegment.id, {
        ...nextSegment,
        journeyMeta: existingMeta ? { ...nextSegment.journeyMeta, status: existingMeta.status, activeSnapshot: existingMeta.activeSnapshot, lastMissedAt: existingMeta.lastMissedAt, lastMissedJourney: existingMeta.lastMissedJourney } : nextSegment.journeyMeta,
      });
      if (!ok) {
        showSnackbar(t.actionFailed ?? 'The change could not be saved. Try again.');
        return false;
      }
      closeQuickAdd();
      return true;
    }
    storeAddSegment(p.id, nextSegment);
    const saved = getPages().find(candidate => candidate.id === p.id)?.segments.at(-1);
    const journeySaved = saved?.journeyMeta?.journeyId === journey.id;
    if (!journeySaved) {
      showSnackbar(t.actionFailed ?? 'The change could not be saved. Try again.');
      return false;
    }
    closeQuickAdd();
    if (extraTab !== 'journeys') showExtraTab('journeys');
    return true;
  }

  function showSnackbar(message: string, snapshot?: RemovedSegmentSnapshot) {
    if (snackbarTimer) clearTimeout(snackbarTimer);
    if (snackbarCloseTimer) clearTimeout(snackbarCloseTimer);
    snackbarClosing = false;
    snackbar = { message, snapshot };
    snackbarTimer = setTimeout(closeSnackbar, 5000);
  }

  function openEditSegment(segment: Segment) {
    editingSegment = segment;
    editingSegmentPageId = pages.find((candidate) => candidate.segments.some((item) => item.id === segment.id))?.id ?? activePageId;
    showQuickAdd = true;
    quickAddPresenting = true;
    departureStore.stopAutoRefresh();
    deviationStore.stopAutoRefresh();
  }

  function handleSavedCardAction(segment: Segment, action: SavedCardActionId) {
    if (action === 'edit') {
      openEditSegment(segment);
      return;
    }
    if (action === 'remove') {
      const pageId = pages.find((candidate) => candidate.segments.some((item) => item.id === segment.id))?.id;
      if (!pageId) return;
      const snapshot = removeSegmentWithSnapshot(pageId, segment.id);
      if (!snapshot) {
        showSnackbar(t.actionFailed ?? 'The change could not be saved. Try again.');
        return;
      }
      const message = segment.journeyMeta ? (t.journeyRemovedUndo ?? 'Journey removed — Undo') : (t.departureRemovedUndo ?? 'Departure removed — Undo');
      showSnackbar(message, snapshot);
      void loadDepartures(true);
    }
  }

  function handleMoveSegment(segment: Segment, toPageId: string) {
    const fromPageId = pages.find((candidate) => candidate.segments.some((item) => item.id === segment.id))?.id;
    if (!fromPageId) return;
    const result = moveSegment(fromPageId, segment.id, toPageId);
    if (!result) {
      showSnackbar(t.actionFailed ?? 'The change could not be saved. Try again.');
      return;
    }
    const destination = pages.find((candidate) => candidate.id === toPageId)?.name ?? '';
    showSnackbar((t.movedToPage ?? 'Moved to {page}').replace('{page}', destination));
  }

  async function shareSavedJourney(segment: Segment) {
    if (!segment.journeyMeta) return;
    const intent = intentFromJourney(segment.journeyMeta);
    const data = journeyShareData(segment, t);
    if (!intent || !data) return;
    const theme = resolveTheme(settings.theme ?? 'system', window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (await shareIntent(intent, data, theme) === 'unsupported') await copyShareLink(intent);
  }

  function undoRemoval() {
    const pending = snackbar?.snapshot;
    if (!pending) return;
    if (restoreSegment(pending)) {
      closeSnackbar();
      void loadDepartures(true);
    } else {
      showSnackbar(t.restoreFailed ?? 'The item could not be restored.');
    }
  }

  function closeSnackbar() {
    if (snackbarTimer) {
      clearTimeout(snackbarTimer);
      snackbarTimer = null;
    }
    if (!snackbar) return;
    snackbarClosing = true;
    if (snackbarCloseTimer) clearTimeout(snackbarCloseTimer);
    snackbarCloseTimer = setTimeout(() => {
      snackbar = null;
      snackbarClosing = false;
      snackbarCloseTimer = null;
    }, 180);
  }

  async function refreshSavedJourneys(page = getActivePage(), force = false): Promise<void> {
    if (!page) return;
    if (journeyRefreshInFlight.has(page.id)) {
      if (force) journeyRefreshPendingForce.add(page.id);
      return;
    }

    journeyRefreshInFlight.add(page.id);
    try {
      const result = await resolveSavedJourneyRefreshes({ page, force });
      const currentPage = getPages().find((candidate) => candidate.id === page.id);
      for (const update of result.updates) {
        const segment = currentPage?.segments.find((candidate) => candidate.id === update.segmentId);
        if (!isCurrentSavedJourney(segment, update)) continue;
        updateSegment(page.id, update.segmentId, update.patch);
      }
      if (result.failedSegmentIds.length > 0 && import.meta.env.DEV) {
        console.warn('[App] Saved journey refresh failed for segments:', result.failedSegmentIds);
      }
    } finally {
      journeyRefreshInFlight.delete(page.id);
      if (journeyRefreshPendingForce.delete(page.id)) {
        const nextPage = getPages().find(candidate => candidate.id === page.id);
        if (nextPage) void refreshSavedJourneys(nextPage, true);
      }
    }
  }

  function handleJourneyAction(pageId: string, segmentId: string, action: SavedJourneyAction): void {
    const page = getPages().find(candidate => candidate.id === pageId);
    const segment = page?.segments.find((item) => item.id === segmentId);
    const meta = segment?.journeyMeta;
    if (!page || !segment || !meta) return;

    const result = reduceSavedJourneyAction(meta, action, Date.now());
    if (result.changed) {
      updateSegment(page.id, segmentId, { journeyMeta: result.nextMeta });
    }
    if (result.shouldRefresh) void refreshSavedJourneys(page, true);
  }

  function activeDeckDestination(): DeckDestination {
    if (utilityView === 'board' && retainedBoardStop) {
      return { kind: 'board', stopId: retainedBoardStop.id };
    }
    if (utilityView === 'nearby') return { kind: 'nearby' };
    return { kind: 'page', pageId: getActivePageId() ?? getPages()[0]?.id ?? '' };
  }

  function pagePosition(pageId: string) {
    return getPages().findIndex((candidate) => candidate.id === pageId);
  }

  function measureDeckWidth() {
    return mainEl?.clientWidth || scrollContainer?.clientWidth || deckWidth || 390;
  }

  function setDeckSlot(pageId: string, element: HTMLElement | null) {
    if (element) deckSlotElements.set(pageId, element);
    else deckSlotElements.delete(pageId);
  }

  function deckSlot(element: HTMLElement, pageId: string) {
    setDeckSlot(pageId, element);
    applyDeckTransforms();
    return {
      update(nextPageId: string) {
        if (nextPageId === pageId) return;
        setDeckSlot(pageId, null);
        pageId = nextPageId;
        setDeckSlot(pageId, element);
      },
      destroy() {
        setDeckSlot(pageId, null);
      },
    };
  }

  function nearbySlot(element: HTMLElement) {
    nearbyViewportEl = element;
    applyDeckTransforms();
    return {
      destroy() {
        if (nearbyViewportEl === element) nearbyViewportEl = null;
      },
    };
  }

  function applyDeckTransforms() {
    for (const [pageId, element] of deckSlotElements) {
      const position = pagePosition(pageId);
      const offset = (position - deckPresentation) * deckWidth;
      element.style.transform = offset === 0 ? 'none' : `translate3d(${offset}px, 0, 0)`;
    }
    if (nearbyViewportEl) {
      const offset = (Math.max(1, getPages().length) - deckPresentation) * deckWidth;
      nearbyViewportEl.style.transform = offset === 0 ? 'none' : `translate3d(${offset}px, 0, 0)`;
    }
  }

  function syncDeckHistory(commit: DeckCommit) {
    if (commit.historyMode === 'none') return;
    const sourcePosition = deckDestinationIndex(deckDestinations, commit.from);
    const targetPosition = deckDestinationIndex(deckDestinations, commit.to);
    if (targetPosition < 0) return;
    if (commit.historyMode === 'replace' || commit.to.kind === 'page') {
      history.replaceState(serializeDeckHistory(history.state, commit.to), '', window.location.href);
      return;
    }
    if (targetPosition > sourcePosition) {
      history.pushState(serializeDeckHistory(history.state, commit.to), '', window.location.href);
    } else if (commit.from.kind !== 'page') {
      history.back();
    }
  }

  function createDeckController() {
    deckWidth = measureDeckWidth();
    deckController = createNavigationDeck({
      destinations: deckDestinations,
      initial: activeDeckDestination(),
      width: deckWidth,
      clock: {
        now: () => performance.now(),
        request: (callback) => requestAnimationFrame(callback),
        cancel: (id) => cancelAnimationFrame(id),
      },
      onFrame: (frame) => {
        deckPresentation = frame.position;
        isTransitioning = frame.moving;
        pageSwipeSettling = frame.moving && !pageSwipeDragging;
        applyDeckTransforms();
      },
      onCommit: (commit) => {
        if (commit.to.kind !== 'page') nearbyVisited = true;
        applyDestination(commit.to);
        syncDeckHistory(commit);
        showPageIndicator();
      },
    });
    deckPresentation = deckController.read().position;
    applyDeckTransforms();
  }

  function releaseFocusBeforeDestination(destination: DeckDestination) {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement)) return;
    const leavesSavedPage = Boolean(activeElement.closest('.page-slot'));
    const leavesUtility = destination.kind === 'page' && Boolean(activeElement.closest('.nearby-viewport'));
    const changesUtilityPanel = (
      destination.kind === 'board' && Boolean(activeElement.closest('.nearby-panel'))
    ) || (
      destination.kind === 'nearby' && Boolean(activeElement.closest('.board-panel'))
    );
    if (leavesSavedPage || leavesUtility || changesUtilityPanel) activeElement.blur();
  }

  function focusUtilityDestination(destination: DeckDestination) {
    if (destination.kind !== 'nearby' && destination.kind !== 'board') return;
    const focus = () => {
      if (utilityView !== destination.kind) return;
      const target = destination.kind === 'board'
        ? document.querySelector<HTMLElement>('.board-panel:not([aria-hidden="true"]) .nearby-topbar > .icon-button')
        : [...document.querySelectorAll<HTMLElement>('.nearby-panel:not([aria-hidden="true"]) .station-card')]
          .find((card) => card.dataset.stopId === retainedBoardStop?.id)
          ?? document.querySelector<HTMLElement>('.nearby-panel:not([aria-hidden="true"]) .station-card.selected');
      target?.focus({ preventScroll: true });
    };
    void tick().then(() => requestAnimationFrame(focus));
    setTimeout(focus, 80);
  }

  function focusSelectedNearbyStation() {
    focusUtilityDestination({ kind: 'nearby' });
  }

  function applyDestination(destination: DeckDestination) {
    releaseFocusBeforeDestination(destination);
    if (destination.kind === 'page') {
      utilityView = 'pages';
      pageSetActivePage(destination.pageId);
      return;
    }
    utilityView = destination.kind;
    departureStore.stopAutoRefresh();
    deviationStore.stopAutoRefresh();
    focusUtilityDestination(destination);
  }

  function navigateDeckTo(position: number, historyMode: 'auto' | 'none' | 'replace' = 'auto', animate = true) {
    const destination = deckDestinations[position];
    if (!destination) return;
    deckController?.update(deckDestinations, measureDeckWidth());
    deckController?.setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    deckController?.goTo(destination, historyMode, animate);
  }

  function handlePageSwitch(pageId: string) {
    const target = pagePosition(pageId);
    if (target >= 0) navigateDeckTo(target);
  }

  function navigateDeckBy(direction: -1 | 1) {
    deckController?.update(deckDestinations, measureDeckWidth());
    deckController?.setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    deckController?.by(direction);
  }

  function closeNearby() {
    if (utilityView === 'nearby') navigateDeckBy(-1);
  }

  function closeBoard() {
    if (utilityView !== 'board') return;
    applyDestination({ kind: 'nearby' });
    deckController?.update(deckDestinations, measureDeckWidth());
    deckController?.setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    deckController?.goTo({ kind: 'nearby' });
    focusSelectedNearbyStation();
  }

  async function handleStationSelection(stop: TransitStopSearchResult) {
    retainedBoardStop = stop;
    await tick();
    const destination: DeckDestination = { kind: 'board', stopId: stop.id };
    const destinations = buildDeckDestinations(pages.length ? pages.map(candidate => candidate.id) : [''], stop.id);
    applyDestination(destination);
    deckController?.update(destinations, measureDeckWidth());
    deckController?.setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    deckController?.goTo(destination);
  }

  function handleDeckPopState(event: PopStateEvent) {
    clearClickSuppression();
    const priorExtra = extraTab;
    const tab = event.state?.nastaExtra;
    setExtraTab(tab === 'journeys' || tab === 'discover' ? tab : null);
    if (priorExtra && !extraTab && extraReturnFocus) {
      const trigger = extraReturnFocus;
      extraReturnFocus = null;
      void tick().then(() => trigger.isConnected && trigger.focus({ preventScroll: true }));
    }
    const destination = parseDeckHistory(event.state);
    if (!destination) return;
    const position = deckDestinationIndex(deckDestinations, destination);
    if (position >= 0) navigateDeckTo(position, 'none');
  }

  function showPageIndicator() {
    if (getPages().length < 2) return;
    pageIndicatorVisible = true;
    if (pageIndicatorTimer) clearTimeout(pageIndicatorTimer);
    pageIndicatorTimer = setTimeout(() => {
      pageIndicatorVisible = false;
      pageIndicatorTimer = null;
    }, PAGE_INDICATOR_DURATION);
  }

  function hidePageIndicator() {
    pageIndicatorVisible = false;
    if (pageIndicatorTimer) clearTimeout(pageIndicatorTimer);
    pageIndicatorTimer = null;
  }

  function pageSwipeIsExcludedTarget(target: EventTarget | null): boolean {
    return target instanceof Element && Boolean(target.closest(
      'a, input, textarea, select, .trip-detail, [contenteditable="true"], [data-no-page-swipe], .map-viewer, .map-preview, .nearby-map.fullscreen, .map-drawer, .segment-swipe-container, .drag-handle, .directions-action, .header-actions, .icon-button, button:not(.card-main):not(.station-card), [role="button"]:not(.card-main):not(.station-card)',
    ));
  }

  function setExtraTab(tab: ExtraTab | null) {
    if (extraTab !== tab) {
      cancelTouchGesture();
      clearClickSuppression();
    }
    extraTab = tab;
    if (tab === 'journeys') {
      journeysOpened = true;
      if (appOnline && appVisible) void refreshJourneysAcrossPages();
    }
    if (tab === 'discover') discoverOpened = true;
  }

  async function refreshJourneysAcrossPages() {
    // Limit requests: refresh saved journeys in page order rather than
    // opening parallel trip-planner requests for every saved page.
    for (const candidate of getPages()) {
      if (extraTab !== 'journeys' || !appOnline || !appVisible) break;
      if (candidate.segments.some(segment => segment.journeyMeta)) await refreshSavedJourneys(candidate);
    }
  }

  function showExtraTab(tab: ExtraTab, trigger?: HTMLElement) {
    if (editing) toggleEdit();
    if (extraTab !== tab) {
      history.pushState({ ...serializeDeckHistory(history.state, activeDeckDestination()), nastaExtra: tab }, '', location.href);
      setExtraTab(tab);
    }
    if (trigger) extraReturnFocus = trigger;
    void tick().then(() => (tab === 'journeys' ? journeyScrollEl : discoverScrollEl)?.focus({ preventScroll: true }));
  }
  let extraReturnFocus: HTMLElement | null = null;

  async function resumeSavedJourney(id: string, trigger: HTMLElement) {
    focusedJourneyId = null;
    showExtraTab('journeys', trigger);
    await tick();
    focusedJourneyId = id;
  }

  function openDiscoverFromStop(stop: TransitStopSearchResult, trigger?: HTMLElement) {
    if (!stop.coord) return;
    discoverContext = { label: stop.name, lat: stop.coord[0], lon: stop.coord[1] };
    showExtraTab('discover', trigger);
  }

  function openJourneySearch() {
    if (!getActivePage()) pageSetActivePage(createPage(t.defaultPageName));
    quickAddIntent = 'journey';
    showQuickAdd = true;
    quickAddPresenting = true;
  }

  function openDepartureSearch() {
    showQuickAdd = true;
    quickAddPresenting = true;
  }

  function closeQuickAdd() {
    const activeElement = document.activeElement;
    showQuickAdd = false;
  }

  function dismissWarning() {
    if (warningBannerEl) {
      gsap.to(warningBannerEl, {
        opacity: 0,
        y: -8,
        duration: 0.15,
        ease: 'power2.in',
        onComplete: () => { siteLookupError = null; }
      });
    } else {
      siteLookupError = null;
    }
  }

  $effect(() => {
    if (siteLookupError && warningBannerEl) {
      gsap.fromTo(warningBannerEl,
        { opacity: 0, y: -10 },
        { opacity: 1, y: 0, duration: 0.25, ease: 'power2.out' }
      );
    }
  });

function toggleEdit() {
  if (hasNoRoutes) {
    const newPageId = createPage(t.defaultPageName);
    pageSetActivePage(newPageId);
    showQuickAdd = true;
    quickAddPresenting = true;
    return;
  }
  editorRequested = true;
  editing = !editing;
  if (editing) {
    departureStore.stopAutoRefresh();
    deviationStore.stopAutoRefresh();
    if (settings.design === 'viola') {
      void tick().then(() => document.querySelector<HTMLElement>('.viola-editor:not([hidden]) [data-surface-control]')?.focus({ preventScroll: true }));
    }
  } else if (utilityView === 'pages') {
    loadDepartures();
  }
}

function navigateFromDock(position: number) {
  if (position < 0 && hasNoRoutes) position = 0;
  const target = deckDestinations[position];
  if (!target) return;
  if (editing) toggleEdit();
  if (extraTab) {
    setExtraTab(null);
    extraReturnFocus = null;
    history.pushState({ ...serializeDeckHistory(history.state, target), nastaExtra: null }, '', location.href);
    navigateDeckTo(position, 'none', false);
  } else {
    navigateDeckTo(position, 'auto', false);
  }
}

function openEditorMap() {
  if (editing) toggleEdit();
  editorMapOpen = true;
}

function closeEditorMap() {
  editorMapOpen = false;
  if (!editing) toggleEdit();
}

function openSettingsFromEditor() {
  toggleEdit();
  openSettingsPanel();
}

function openSettingsPanel() {
  settingsRequested = true;
  showSettings = true;
  departureStore.stopAutoRefresh();
  deviationStore.stopAutoRefresh();
}

function closeSettingsPanel() {
  showSettings = false;
  loadDepartures();
}

  function clearClickSuppression() {
    suppressNextClick = false;
    if (suppressClickTimer) clearTimeout(suppressClickTimer);
    suppressClickTimer = null;
  }

  function armClickSuppression() {
    clearClickSuppression();
    suppressNextClick = true;
    suppressClickTimer = setTimeout(clearClickSuppression, 500);
  }

  function handleTouchStart(event: TouchEvent) {
    if ((editing && !violaEditorOpen) || isRefreshing || editorMapOpen || showSettings || quickAddPresenting || extraTab) return;
    if (event.touches.length !== 1) {
      cancelTouchGesture();
      return;
    }
    const touch = event.touches[0];
    clearClickSuppression();
    const target = event.target instanceof Element ? event.target : null;
    const editorPageName = violaEditorOpen && target?.closest('.page-name-btn');
    const editorControl = violaEditorOpen && target?.closest('.page-drag-handle, .sheet-overlay, .page-swipe-container:has(.page-delete-action[aria-hidden="false"])');
    if ((pageSwipeIsExcludedTarget(target) && !editorPageName) || editorControl) {
      resetTouch();
      return;
    }
    touchIdentifier = touch.identifier;
    swipeStartX = touch.clientX;
    swipeStartY = touch.clientY;
    deckWidth = measureDeckWidth();
    touchIntent = 'pending';
    editorSwipe = false;
    editorSwipeSamples = [{ x: touch.clientX, time: performance.now() }];
    // Catch an in-flight swipe without turning a resting tap into navigation.
    if (!violaEditorOpen && deckController?.read().moving) deckController.beginDrag(touch.clientX);
    pullTriggered = false;
  }

  function trackedTouch(touches: TouchList): Touch | null {
    if (touchIdentifier === null) return null;
    for (let index = 0; index < touches.length; index += 1) {
      const touch = touches[index];
      if (touch.identifier === touchIdentifier) return touch;
    }
    return null;
  }

  function handleTouchMove(event: TouchEvent) {
    if ((editing && !violaEditorOpen) || isRefreshing || editorMapOpen || showSettings || quickAddPresenting || extraTab) return;
    if (event.touches.length !== 1) {
      cancelTouchGesture();
      return;
    }
    const touch = trackedTouch(event.touches);
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    const dy = touch.clientY - swipeStartY;
    if (touchIntent === 'pending') {
      touchIntent = pageSwipeIntent(dx, dy);
      if (touchIntent === 'horizontal') {
        if (violaEditorOpen && dx < 0) {
          // A left swipe on an editor row belongs to its swipe-to-delete gesture.
          resetTouch();
          return;
        }
        editorSwipe = violaEditorOpen;
        if (editorSwipe) {
          if (deckController?.read().moving) deckController.resumeInterrupted();
        } else {
          pageSwipeDragging = true;
          deckController?.beginDrag(swipeStartX);
        }
        armClickSuppression();
      } else if (touchIntent === 'vertical') {
        if (deckController?.read().moving) deckController.resumeInterrupted();
      }
    }

    if (touchIntent === 'horizontal') {
      event.preventDefault();
      if (editorSwipe) {
        editorSwipeSamples.push({ x: touch.clientX, time: performance.now() });
        if (editorSwipeSamples.length > 8) editorSwipeSamples.shift();
      } else {
        deckController?.drag(touch.clientX, performance.now());
      }
      return;
    }

    if (touchIntent !== 'vertical' || violaEditorOpen) return;
    clearClickSuppression();
    const atTop = !scrollContainer || scrollContainer.scrollTop === 0;
    if (atTop && dy > 0 && dy > Math.abs(dx) * 1.2) {
      pullDistance = Math.min(dy * 0.55, PULL_MAX);
    } else if (pullDistance > 0) {
      pullDistance = 0;
    }
  }

  function nonPassiveTouchMove(node: HTMLElement) {
    return {
      destroy: on(node, 'touchmove', handleTouchMove, { passive: false }),
    };
  }

  function resetTouch() {
    touchIdentifier = null;
    touchIntent = 'pending';
    swipeStartX = 0;
    swipeStartY = 0;
    editorSwipe = false;
    editorSwipeSamples = [];
  }

  function cancelTouchGesture() {
    if (touchIdentifier === null) return;
    if (pageSwipeDragging) deckController?.cancelDrag();
    else if (deckController?.read().moving) deckController.resumeInterrupted();
    pageSwipeDragging = false;
    pullDistance = 0;
    pullTriggered = false;
    clearClickSuppression();
    resetTouch();
  }

  async function handleTouchEnd(event: TouchEvent) {
    const touch = trackedTouch(event.changedTouches);
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    if (touchIntent === 'horizontal' && editorSwipe) {
      const correctDirection = dx > 0;
      const velocity = recentVelocity([...editorSwipeSamples, { x: touch.clientX, time: performance.now() }]);
      resetTouch();
      // The editor is a static view: commit the same directional gesture without animating it.
      if (correctDirection && shouldCompletePageSwipe(dx, velocity, deckWidth)) {
        navigateFromDock(deckDestinationIndex(deckDestinations, { kind: 'nearby' }));
      }
      return;
    }
    if (touchIntent === 'horizontal') {
      deckController?.release(performance.now());
      pageSwipeDragging = false;
      resetTouch();
      return;
    }

    if (touchIntent === 'vertical' && pullDistance >= PULL_THRESHOLD) {
      pullTriggered = true;
      pullDistance = 0;
      resetTouch();
      await triggerManualRefresh();
      return;
    }
    if (deckController?.read().moving) deckController.resumeInterrupted();
    pullDistance = 0;
    resetTouch();
  }

  function handleDeckClick(event: MouseEvent) {
    if (!suppressNextClick) return;
    const fromTouch = (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } })
      .sourceCapabilities?.firesTouchEvents;
    if (!fromTouch) {
      clearClickSuppression();
      return;
    }
    clearClickSuppression();
    event.preventDefault();
    event.stopPropagation();
  }

  async function triggerManualRefresh() {
    const currentPage = getActivePage();
    if (!currentPage?.segments || isRefreshing) return;
    isRefreshing = true;
    await tick();
    if (ptrSpinnerEl) {
      gsap.fromTo(ptrSpinnerEl,
        { scale: 0.6, rotation: -90 },
        { scale: 1, rotation: 0, duration: 0.5, ease: 'back.out(2.5)' },
      );
    }
    try {
      const inputs = await resolveMissingSiteIds(buildDepartureInputs(currentPage.segments));
      const { requests } = toDepartureStoreArgs(inputs);
      if (requests.length === 0) return;
      await departureStore.refresh(
        requests,
        true,
        null
      );
      await refreshDisruptions(currentPage.segments, { force: true });
    } catch (error) {
      if (import.meta.env.DEV) console.error('[App] manual refresh failed', error);
    } finally {
      isRefreshing = false;
    }
  }

  function resolveShareIntentPage(intent: ShareIntent): string | null {
    const allPages = getPages();
    if (!allPages || allPages.length === 0) return null;
    if (intent.kind === 'departure') {
      for (const page of allPages) {
        if (!page.segments) continue;
        for (const segment of page.segments) {
          if (segment.journeyMeta) continue;
          if (
            segment.fromStop.siteId === intent.siteId &&
            segment.line === intent.line &&
            segment.direction.destination === intent.direction
          ) {
            return page.id;
          }
        }
      }
    } else {
      for (const page of allPages) {
        if (!page.segments) continue;
        for (const segment of page.segments) {
          const meta = segment.journeyMeta;
          if (!meta) continue;
          const origin = meta.query?.origin ?? meta.originLabel;
          const dest = meta.query?.destination ?? meta.destLabel;
          if (origin === intent.origin && dest === intent.dest) return page.id;
        }
      }
    }
    return null;
  }

  function consumeShareHash() {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash) return;
    const intent = parseShareHash(hash);
    if (!intent) return;
    const pageId = resolveShareIntentPage(intent);
    if (pageId) pageSetActivePage(pageId);
    // Strip consumed share hashes only; leave unrelated hashes untouched.
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  onMount(() => {
    createDeckController();
    timeOfDayStart();
    initializeCacheLifecycle();
    const openedFromSharedLink = Boolean(parseShareHash(window.location.hash));
    consumeShareHash();
    const handleHashChange = () => consumeShareHash();
    const handleResize = () => deckController?.update(deckDestinations, measureDeckWidth());
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('resize', handleResize);
    window.addEventListener('popstate', handleDeckPopState);
    const initialDestination = activeDeckDestination();
    history.replaceState(
      { ...serializeDeckHistory(history.state, initialDestination), nastaExtra: null },
      '',
      window.location.href,
    );
    // pageStore.syncFromRoutes() is called automatically on creation

    // pageStore handles active page initialization; the page-id effect starts
    // the first departure load after initialization and avoids a duplicate
    // clear/reload cycle here.

    const unsub = departureStore.subscribe(data => { departures = data; });
    const unsubDeviations = deviationStore.subscribe(state => {
      deviationHealthBySegment = state.bySegmentId;
      deviationStationAlerts = state.stationAlerts;
    });

    appVisible = !document.hidden;
    appOnline = navigator.onLine;
    startupReady = true;
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('nasta-app-ready'));
      if (!openedFromSharedLink && !hasSeenRelease()) releaseNotesMode = 'latest';
    });

    journeyRefreshInterval = setInterval(() => {
      if (!document.hidden && appOnline) {
        if (extraTab === 'journeys') void refreshJourneysAcrossPages();
        else void refreshSavedJourneys(getActivePage());
      }
    }, 15000);

    const unsubscribeLifecycle = subscribeToPlatformLifecycle(({ isVisible, isOnline: online }) => {
      departureStore.setConnectivity(online);
      appVisible = isVisible;
      appOnline = online;
      if (!isVisible || !online) return;

      const currentPage = getActivePage();
      if (extraTab === 'journeys') void refreshJourneysAcrossPages();
      else if (currentPage?.segments) void refreshSavedJourneys(currentPage, true);
    });

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('popstate', handleDeckPopState);
      unsub();
      unsubDeviations();
      unsubscribeLifecycle();
      if (journeyRefreshInterval) clearInterval(journeyRefreshInterval);
    };
  });

  function handleKeyDown(e: KeyboardEvent) {
    if (tripDetail || editing || editorMapOpen || showSettings || showQuickAdd || extraTab) return;

    // Ignore if typing in an input, textarea, or contenteditable
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || (activeEl as HTMLElement).isContentEditable)) {
      return;
    }

    if (e.key === 'ArrowRight') {
      clearClickSuppression();
      e.preventDefault();
      navigateDeckBy(1);
    } else if (e.key === 'ArrowLeft') {
      clearClickSuppression();
      e.preventDefault();
      navigateDeckBy(-1);
    } else if (e.key === 'Escape' && showNearby) {
      clearClickSuppression();
      e.preventDefault();
      navigateDeckBy(-1);
    }
  }

  onDestroy(() => {
    timeOfDayStop();
    departureStore.stopAutoRefresh();
    deviationStore.stopAutoRefresh();
    stopCacheLifecycle();
    if (snackbarTimer) clearTimeout(snackbarTimer);
    if (snackbarCloseTimer) clearTimeout(snackbarCloseTimer);
    if (pageIndicatorTimer) clearTimeout(pageIndicatorTimer);
    if (suppressClickTimer) clearTimeout(suppressClickTimer);
    deckController?.destroy();
    nearbySession.destroy();
    pageActivation.destroy();
    window.removeEventListener('popstate', handleDeckPopState);
  });
  let dockHeight = $state(60);

  function measureDock(node: HTMLElement) {
    const measure = () => {
      if (node.offsetHeight > 0) dockHeight = node.offsetHeight;
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }
</script>

{#snippet primaryDock()}
  <nav class="primary-dock" use:measureDock hidden={editorMapOpen || showSettings || quickAddPresenting || (editing && !violaEditorOpen)} aria-label={t.pageNavigation ?? 'Navigation'}>
    <button type="button" class:active={!editing && !extraTab && utilityView === 'pages'} aria-label={t.departuresSection} aria-current={!editing && !extraTab && utilityView === 'pages' ? 'page' : undefined} onclick={() => navigateFromDock(pagePosition(activePageId ?? ''))}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <span>{t.departuresSection}</span>
    </button>
    <button type="button" class:active={!editing && !extraTab && showNearby} aria-label={t.mapTab} aria-current={!editing && !extraTab && showNearby ? 'page' : undefined} onclick={() => { openMapRequest += 1; navigateFromDock(deckDestinationIndex(deckDestinations, { kind: 'nearby' })); }}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
      <span>{t.mapTab}</span>
    </button>
    <button type="button" class:active={extraTab === 'journeys'} aria-current={extraTab === 'journeys' ? 'page' : undefined} onclick={(event) => showExtraTab('journeys', event.currentTarget)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v4a2 2 0 0 0 2 2h8a2 2 0 0 1 2 2v2"/></svg><span>{t.journeysSection}</span>
    </button>
    <button type="button" class:active={extraTab === 'discover'} aria-current={extraTab === 'discover' ? 'page' : undefined} onclick={(event) => showExtraTab('discover', event.currentTarget)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linejoin="round" d="m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z"/></svg><span>{t.discoverTab}</span>
    </button>
  </nav>
{/snippet}

<svelte:window onkeydown={handleKeyDown} />

<ErrorBoundary>
  <main
    id="main-content"
    class:viola-frame={settings.design === 'viola'}
    style:--dock-height={`${dockHeight}px`}
    bind:this={mainEl}
    use:nonPassiveTouchMove
    ontouchstart={handleTouchStart}
    ontouchend={handleTouchEnd}
    ontouchcancel={cancelTouchGesture}
    onclickcapture={handleDeckClick}
  >
    <div
      class="pull-indicator"
      class:refreshing={isRefreshing}
      style="--pull: {pullDistance}px; --progress: {Math.min(pullDistance / PULL_THRESHOLD, 1)}"
    >
      {#if isRefreshing}
        <div class="ptr-spinner" bind:this={ptrSpinnerEl}>
          <svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
            <path d="M12,1A11,11,0,1,0,23,12,11,11,0,0,0,12,1Zm0,19a8,8,0,1,1,8-8A8,8,0,0,1,12,20Z" opacity=".25"/>
            <path d="M12,4a8,8,0,0,1,7.89,6.7A1.53,1.53,0,0,0,21.38,12h0a1.5,1.5,0,0,0,1.48-1.75,11,11,0,0,0-21.72,0A1.5,1.5,0,0,0,2.62,12h0a1.53,1.53,0,0,0,1.49-1.3A8,8,0,0,1,12,4Z">
              <animateTransform attributeName="transform" type="rotate" dur="0.75s" values="0 12 12;360 12 12" repeatCount="indefinite"/>
            </path>
          </svg>
        </div>
      {:else}
        <svg class="ptr-icon" bind:this={ptrIconEl} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
          <path d="M12,1A11,11,0,1,0,23,12,11,11,0,0,0,12,1Zm0,19a8,8,0,1,1,8-8A8,8,0,0,1,12,20Z" opacity=".25"/>
          <path d="M12,4a8,8,0,0,1,7.89,6.7A1.53,1.53,0,0,0,21.38,12h0a1.5,1.5,0,0,0,1.48-1.75,11,11,0,0,0-21.72,0A1.5,1.5,0,0,0,2.62,12h0a1.53,1.53,0,0,0,1.49-1.3A8,8,0,0,1,12,4Z"/>
        </svg>
      {/if}
    </div>

    {#if siteLookupError}
      <div class="warning-banner" bind:this={warningBannerEl}>
        <span>{siteLookupError}</span>
        <SurfaceControl class="warning-dismiss" kind="close" label={t.dismissHint} onclick={dismissWarning} />
      </div>
    {/if}

    <div class="scroll-container" class:has-dock-tail={!hasNoRoutes} inert={Boolean(extraTab) || showNearby || violaEditorOpen} bind:this={scrollContainer} onscroll={hidePageIndicator}>
      <div class="page-deck">
        {#if hasNoRoutes}
          <div class="page-transition-inner page-slot">
            <header class="empty-page-chrome">
              <h1 class="empty-page-title">Nästa</h1>
              <div class="empty-header-actions">
                {#if settings.design !== 'viola'}
                  <button type="button" class="empty-header-action" onclick={toggleEdit} aria-label={t.addSegment}>
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html plusIcon}</svg>
                  </button>
                {/if}
                <button type="button" class="empty-header-action" onclick={openSettingsPanel} aria-label={t.settings}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html settingsGear}</svg>
                </button>
              </div>
            </header>
            <div class="empty-state">
              <div class="empty-illustration">
                <img src={logoPath} alt="Nästa" width="90" height="90" />
              </div>
              <p>{t.noPagesDesc}</p>
              <button
                class="empty-cta"
                onclick={toggleEdit}
              >
                <span>{t.addSegment}</span>
              </button>
            </div>
          </div>
        {:else}
          {#each deckPageSlots as slot (slot.page.id)}
            <div
              class="page-transition-inner page-slot"
              class:page-slot-preview={!slot.active}
              class:deck-moving={pageSwipeDragging || pageSwipeSettling}
              aria-hidden={!slot.active || violaEditorOpen ? 'true' : undefined}
              inert={!slot.active || violaEditorOpen}
              use:deckSlot={slot.page.id}
            >
            <SegmentDepartures
              page={slot.page}
              preview={!slot.active}
              deviationHealthBySegment={deviationHealthBySegment}
              deviationStationAlerts={deviationStationAlerts}
              onSwitchPage={handlePageSwitch}
              onEditToggle={toggleEdit}
              onOpenSettings={openSettingsPanel}
              onQuickAdd={openDepartureSearch}
              onScroll={hidePageIndicator}
              onJourneyAction={(id, action) => handleJourneyAction(slot.page.id, id, action)}
              resumeJourney={activeJourneySegment}
              onResumeJourney={resumeSavedJourney}
              onSavedCardAction={handleSavedCardAction}
              onMoveSegment={handleMoveSegment}
              nearbySession={nearbySession}
              nearbyPreviewActive={slot.active}
              onOpenNearby={() => navigateDeckTo(deckDestinationIndex(deckDestinations, { kind: 'nearby' }))}
              onSelectNearbyStation={handleStationSelection}
              onOpenDeparture={openTripDetail}
            />
            </div>
          {/each}
        {/if}
      </div>

    </div>

    {#if nearbyMounted}
      <div
        class="nearby-viewport"
        class:deck-moving={pageSwipeDragging || pageSwipeSettling}
        class:behind-tab={Boolean(extraTab)}
        bind:this={nearbyViewportEl}
        use:nearbySlot
        aria-hidden={showNearby && !extraTab && !violaEditorOpen ? undefined : 'true'}
        inert={!showNearby || Boolean(extraTab) || violaEditorOpen}
      >
          {#key nearbySurfaceAttempt}
            {#await loadNearbySurface()}
              <div class="nearby-preview-shell" aria-hidden="true">
                <div class="nearby-preview-header"><span></span><div><i></i><b></b></div><span></span></div>
                <div class="nearby-preview-map"></div>
                <div class="nearby-preview-search"></div>
                <div class="nearby-preview-card"></div>
                <div class="nearby-preview-card"></div>
              </div>
            {:then { default: NearbySurface }}
              <NearbySurface
                onBack={() => closeNearby()}
                onBoardBack={() => closeBoard()}
                onSelectStation={handleStationSelection}
                onOpenDeparture={openTripDetail}
                onExploreStop={openDiscoverFromStop}
                onOpenSettings={openSettingsPanel}
                boardStop={retainedBoardStop}
                view={utilityView === 'board' ? 'board' : 'nearby'}
                session={nearbySession}
                preview={!showNearby || Boolean(extraTab) || violaEditorOpen}
                prepareMap={pageSwipeSettling}
                {openMapRequest}
              />
            {:catch}
              <div class="nearby-preview-shell nearby-load-fallback">
                <p>Couldn’t load Nearby.</p>
                <button type="button" onclick={retryNearbySurface}>Try again</button>
              </div>
            {/await}
          {/key}
      </div>
    {/if}

    {#if !extraTab && pages.length >= 1 && !editing && !hasNoRoutes && (settings.design !== 'viola' || !showNearby)}
            <div class="page-dot-indicator" class:visible={pageIndicatorVisible || showNearby} aria-hidden="true">
              <div class="page-dots">
                <span class="nearby-dot" class:active={showNearby} aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M4 5.5 10 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21V5.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 3v15.5M15 6.5V21" stroke="currentColor" stroke-width="1.8"/></svg>
                </span>
                {#each pages as p, i (p.id)}
                  <span
                    class="dot"
                    class:active={p.id === activePageId}
                    aria-hidden="true"
                  ></span>
                {/each}
              </div>
            </div>
    {/if}

    {#if settingsRequested}
    <DeferredSurface load={() => import('./components/SettingsPanel.svelte')} onClose={() => { settingsRequested = false; closeSettingsPanel(); }}>
      {#snippet children(SettingsPanel)}
        <SettingsPanel
      isOpen={showSettings}
      onClose={closeSettingsPanel}
      onOpenReleaseNotes={openReleaseHistory}
    />
      {/snippet}
    </DeferredSurface>

    {/if}

    {#snippet editorContent()}
      <div class="editor-body">
        <DeferredSurface contained load={() => import('./components/PageEditor.svelte')} onClose={toggleEdit}>
          {#snippet children(PageEditor)}
            <PageEditor
              pages={pages}
              activePageId={activePageId ?? ''}
              onSwitchPage={handlePageSwitch}
              allowRightNavigation={settings.design === 'viola'}
            />
          {/snippet}
        </DeferredSurface>
      </div>
    {/snippet}

    {#if editorRequested && !hasNoRoutes && page}
      {#if settings.design === 'viola'}
        <section class="viola-editor editor-sheet" aria-labelledby="viola-editor-title" hidden={!editing}>
          <StationTopbar
            title={t.managePages ?? t.editingPage}
            titleId="viola-editor-title"
            backLabel={t.closeEditor}
            onBack={toggleEdit}
            onNetworkMap={openEditorMap}
            onOpenSettings={openSettingsFromEditor}
            viola
          />
          {@render editorContent()}
        </section>
      {:else}
        <Sheet
          isOpen={editing}
          onClose={toggleEdit}
          title={t.managePages ?? t.editingPage}
          closeAriaLabel={t.closeEditor}
          overlayClass="editor-overlay"
          sheetClass="editor-sheet"
        >
          {@render editorContent()}
        </Sheet>
      {/if}
    {/if}

    {#if editorRequested}
      <MapViewer
        isOpen={editorMapOpen}
        historyId="editor-railway-map"
        onOpen={openEditorMap}
        onClose={closeEditorMap}
        mapSrc={import.meta.env.BASE_URL + 'SL_railway_map.svg'}
      />
    {/if}

    {#if quickAddPresenting && page}
      <Sheet
        isOpen={showQuickAdd}
        onClose={closeQuickAdd}
        onExitComplete={() => { quickAddPresenting = false; editingSegment = null; editingSegmentPageId = null; quickAddIntent = null; }}
        title={quickAddIntent === 'journey' ? t.searchJourneyTab : t.addSegment}
        closeAriaLabel={t.closeAdd}
        showHeader={false}
        overlayClass="quick-add-backdrop"
        sheetClass="quick-add-sheet quick-add-drawer"
      >
        {#snippet children()}
          <DeferredSurface contained load={() => import('./components/AddExperience.svelte')} onClose={closeQuickAdd}>
      {#snippet children(AddExperience)}
        <AddExperience
            idPrefix="quick-add"
            variant="drawer"
            closeAriaLabel={t.closeAdd}
            onClose={closeQuickAdd}
            mode={editingSegment ? 'edit' : 'add'}
            addIntent={quickAddIntent ?? undefined}
            editSegment={editingSegment ?? undefined}
            editKind={editingSegment?.journeyMeta ? 'journey' : 'departure'}
            onStopSelect={handleQuickAdd}
            onJourneySelect={handleJourneySelect}
          />
      {/snippet}
    </DeferredSurface>
        {/snippet}
      </Sheet>
    {/if}

    {#if snackbar}
      <Snackbar
        message={snackbar.message}
        actionLabel={snackbar.snapshot ? (t.undo ?? 'Undo') : undefined}
        onAction={snackbar.snapshot ? undoRemoval : undefined}
        onClose={closeSnackbar}
        closeLabel={t.dismissHint}
        closing={snackbarClosing}
      />
    {/if}

    {#if tripDetail}
      {@const { detail, trigger } = tripDetail}
      <DeferredSurface contained load={() => import('./components/DepartureDetail.svelte')} onClose={closeTripDetail}>
        {#snippet children(DepartureDetail)}
          <DepartureDetail {detail} {trigger} onClose={closeTripDetail} />
        {/snippet}
      </DeferredSurface>
    {/if}

    {#if journeysOpened}
      <div class="primary-surface" tabindex="-1" bind:this={journeyScrollEl} hidden={extraTab !== 'journeys'} data-no-page-swipe>
        <DeferredSurface contained load={loadJourneys} onClose={() => navigateFromDock(pagePosition(activePageId ?? ''))}>
          {#snippet children(JourneysPage)}
            <JourneysPage {pages} {focusedJourneyId} onSearch={openJourneySearch} onSaveJourney={(journey: Journey) => { if (!getActivePage()) pageSetActivePage(createPage(t.defaultPageName)); return handleJourneySelect(journey); }} onAction={handleJourneyAction} onEdit={(_: string, segment: Segment) => openEditSegment(segment)}
              onSavedCardAction={(_: string, segment: Segment, action: SavedCardActionId) => handleSavedCardAction(segment, action)}
              onMove={(_: string, segment: Segment, target: string) => handleMoveSegment(segment, target)}
              onShare={shareSavedJourney} />
          {/snippet}
        </DeferredSurface>
      </div>
    {/if}
    {#if discoverOpened}
      <div class="primary-surface" tabindex="-1" bind:this={discoverScrollEl} hidden={extraTab !== 'discover'} data-no-page-swipe>
        <DeferredSurface contained load={loadDiscover} onClose={() => navigateFromDock(pagePosition(activePageId ?? ''))}>
          {#snippet children(DiscoverPage)}
            <DiscoverPage active={extraTab === 'discover'} context={discoverContext} journeyDestination={discoverJourneyDestination} />
          {/snippet}
        </DeferredSurface>
      </div>
    {/if}
    {@render primaryDock()}
  </main>
</ErrorBoundary>
<UpdateBanner />
{#if releaseNotesMode}
  <ReleaseNotes mode={releaseNotesMode} onClose={closeReleaseNotes} />
{/if}


<footer class="attribution">
  {t.attribution} <a href="https://trafiklab.se" target="_blank" rel="noopener">Trafiklab</a>
</footer>

<style>
  @font-face {
    font-family: 'Viola';
    src: url('/fonts/dm-sans-latin-500-700.woff2') format('woff2');
    font-style: normal;
    font-weight: 500 700;
    font-display: swap;
  }

  main {
    --dock-bottom: max(6px, calc(var(--safe-area-inset-bottom) + 2px));
    --dock-content-inset: calc(var(--dock-bottom) + var(--dock-height) + 8px);
  }
  /* Share the standalone viewport across tabs and themes. Avoid an explicit
     viewport height on resume; the dock applies the bottom safe area once. */
  :global(html[data-app-display='standalone']) main {
    position: fixed;
    inset: 0;
    height: auto;
  }
  :global(html[data-design='viola'] body) { font-family: 'Viola', sans-serif; }
  :global(html[data-design='viola'] button),
  :global(html[data-design='viola'] input),
  :global(html[data-design='viola'] select) { font-family: inherit; }
  :global(html[data-design='viola'] ::selection) { background: var(--accent); color: var(--text-on-accent); }
  :global(html[data-design='viola']) .scroll-container { padding: 0; }
  .scroll-container.has-dock-tail,
  .viola-editor :global(.tab-content) {
    padding-bottom: var(--dock-content-inset);
    scroll-padding-bottom: var(--dock-content-inset);
  }

  .primary-dock {
    position: absolute;
    z-index: 350;
    left: 50%;
    bottom: var(--dock-bottom);
    display: flex;
    align-items: center;
    gap: 3px;
    width: min(420px, calc(100% - 48px));
    padding: 6px;
    border-radius: 99px;
    background: var(--surface-elevated);
    box-shadow: 0 8px 25px #00000022;
    transform: translateX(-50%);
  }
  .primary-surface {
    position: absolute;
    inset: 0;
    /* Above the retained map deck, below the dock and modal dialogs. */
    z-index: calc(var(--z-overlay) + 2);
    padding-bottom: var(--dock-content-inset);
    scroll-padding-bottom: var(--dock-content-inset);
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--bg);
  }
  .primary-surface[hidden] { display: none; }
  .primary-surface:focus { outline: none; }
  main:not(.viola-frame) .primary-dock { border: 1px solid var(--border); border-radius: 16px; }
  main:not(.viola-frame) .primary-dock button { border-radius: 11px; }
  .editor-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .editor-body > :global(p[role='status']),
  .editor-body > :global(p[role='alert']) {
    margin: 16px;
  }

  .viola-editor {
    position: absolute;
    inset: 0;
    z-index: calc(var(--z-overlay) + 1);
    display: flex;
    flex-direction: column;
    background: var(--bg);
    transition: none !important;
  }

  .primary-dock[hidden],
  .viola-editor[hidden] { display: none; }

  .primary-dock button {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    min-height: 48px;
    padding: 5px 3px;
    border: 0;
    border-radius: 99px;
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 11px;
    line-height: 1.15;
    font-weight: 700;
    text-align: center;
    cursor: pointer;
    touch-action: manipulation;
    transition: none !important;
  }
  .primary-dock button.active { background: var(--accent-subtle); color: var(--text); }
  .viola-frame .primary-dock button.active { background: var(--accent); color: var(--text-on-accent); }
  .primary-dock button:active { opacity: 1; }
  .primary-dock svg { width: 19px; height: 19px; flex: 0 0 auto; }
  @media (hover: hover) { .primary-dock button:not(.active):hover { background: var(--surface-hover); } }
  @media (prefers-reduced-motion: reduce) { .primary-dock button { transition: none !important; } }

  :global(*) {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  :global(html),
  :global(body) {
    font-family: 'Satoshi', 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    background: var(--bg);
    color: var(--text);
    block-size: 100dvh;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    overscroll-behavior: contain;
  }


  :global(:root) {
    scrollbar-width: thin;
    scrollbar-color: var(--border-subtle) transparent;
  }

  /* Webkit fallback */
  :global(::-webkit-scrollbar) { width: 10px; }
  :global(::-webkit-scrollbar-track) { background: transparent; }
  :global(::-webkit-scrollbar-thumb) {
    background-color: var(--border-subtle);
    border-radius: 10px;
    border: 2px solid var(--bg);
  }

  @media (prefers-reduced-motion: reduce) {
    :global(*),
    :global(*::before),
    :global(*::after) {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 160ms !important;
      transition-delay: 0ms !important;
      transition-property: color, background-color, border-color, opacity, box-shadow, fill, stroke !important;
    }
  }

  /* Focus-visible: ensure visible outline on all themes */
  :global(:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  :global(:focus:not(:focus-visible)) {
    outline: none;
  }

  /* Pointer-only restoration overrides component focus rings until keyboard input or blur. */
  :global(button[data-trip-pointer-focus]:focus) {
    outline: none !important;
  }

  /* Global button press feedback for snappy feel */
  :global(button) {
    transition: opacity 120ms ease, background-color 120ms ease, border-color 120ms ease;
    -webkit-tap-highlight-color: transparent;
  }
  :global(button:active) {
    opacity: 0.9;
  }
  :global(button:disabled) {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Light fallback tokens; applyTheme() replaces these at runtime. */
  :global(:root) {
    --bg:              #F7F7F5;
    --surface:         #FFFFFF;
    --surface-emphasis:#F0F0ED;
    --surface-elevated:#FFFFFF;
    --surface-hover:   #F3F3F0;
    --surface-pressed: #EDEDE9;
    --border:          #D8D8D3;
    --border-strong:   #B9B9B2;
    --border-subtle:   #D8D8D3;
    --text:            #171717;
    --text-secondary:  #4F4F4B;
    --text-muted:      #6B6B66;
    --text-ghost:      #8A8A84;
    --text-decorative: #8A8A84;
    --accent:          #171717;
    --accent-subtle:   rgba(23,23,23,0.08);
    --text-on-accent:  #FFFFFF;
    --shadow-tint:     rgba(23,23,23,0.10);
    --page-work:       #2563EB;
    --page-home:       #059669;
    --color-success:   #171717;
    --color-success-subtle: transparent;
    --color-success-bg: transparent;
    --color-error:     #A94848;
    --color-error-subtle: #FFF0EF;
    --color-error-bg:  #FFF0EF;
    --color-warning:   #956B12;
    --color-warning-subtle: #FFF7E2;
    --color-warning-bg: #FFF7E2;
    --color-info:      #356A86;
    --color-info-subtle: #EEF7FA;
    --color-info-bg:   #EEF7FA;
    --layout-max-width: 480px;
    --page-gutter: 16px;
    --transit-card-padding-inline: 14px;
    --sheet-padding-inline: 16px;
    --safe-area-inset-top: env(safe-area-inset-top, 0px);
    --safe-area-inset-bottom: env(safe-area-inset-bottom, 0px);

    /* Border-radius scale */
    --radius-sm: 8px;
    --radius-md: 12px;
    --radius-lg: 14px;
    --radius-full: 999px;

    /* Z-index scale */
    --z-sticky: 100;
    --z-overlay: 300;
    --z-dialog: 400;
    --z-toast: 500;
  }

  main {
    position: relative;
    max-width: var(--layout-max-width, 480px);
    margin: 0 auto;
    height: 100dvh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    touch-action: pan-y pinch-zoom;
    background: var(--bg);
  }

  .pull-indicator {
    display: flex;
    align-items: center;
    justify-content: center;
    height: var(--pull, 0px);
    overflow: hidden;
    flex-shrink: 0;
  }

  .pull-indicator.refreshing {
    height: 52px;
  }

  .ptr-icon {
    width: 26px;
    height: 26px;
    color: var(--accent);
    opacity: var(--progress, 0);
    transition: opacity 0.15s ease;
  }

  .ptr-spinner {
    width: 26px;
    height: 26px;
  }
  .ptr-spinner svg {
    width: 100%;
    height: 100%;
    color: var(--accent);
  }

  .scroll-container {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: var(--bg);
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    touch-action: pan-y pinch-zoom;
    padding: 0 var(--page-gutter) 0;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  .scroll-container::-webkit-scrollbar {
    display: none;
  }

  .page-transition-inner {
    width: 100%;
    min-height: 100%;
    display: flex;
    flex-direction: column;
  }

  .page-deck {
    position: relative;
    min-height: 100%;
    overflow: hidden;
  }

  .page-slot {
    transform: none;
  }

  .page-slot :global(.card-main),
  .nearby-viewport :global(.station-card) {
    touch-action: manipulation;
  }

  .page-slot-preview {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .deck-moving {
    will-change: transform;
  }

  @media (prefers-reduced-motion: reduce) {
    .deck-moving { will-change: auto; }
  }

  .page-dot-indicator {
    position: absolute;
    left: 50%;
    bottom: var(--dock-content-inset, calc(12px + env(safe-area-inset-bottom, 0px)));
    display: flex;
    justify-content: center;
    pointer-events: none;
    z-index: var(--z-sticky);
    opacity: 0;
    transform: translate(-50%, 4px);
    transition: opacity 160ms ease, transform 160ms ease;
  }

  .page-dot-indicator.visible {
    opacity: 1;
    transform: translate(-50%, 0);
  }

  .page-dots {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    border: none;
    padding: 0;
    background: var(--text-ghost);
    flex-shrink: 0;
    transition: background 0.15s ease, transform 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }

  .dot.active {
    background: var(--text);
    transform: scale(1.3);
  }

  /* Normalize scrollbars across browsers and prevent double scrollbars */
  :global(*)::-webkit-scrollbar {
    width: 12px;
  }

  :global(*)::-webkit-scrollbar-track {
    background: transparent;
  }

  :global(*)::-webkit-scrollbar-thumb {
    background-color: var(--border-subtle);
    border-radius: 20px;
    border: 3px solid var(--bg);
  }

  /* Fix for Chrome 125+ bug where both native and custom scrollbars appear */
  @supports not selector(::-webkit-scrollbar) {
    .scroll-container {
      scrollbar-width: thin;
      scrollbar-color: var(--border-subtle) var(--bg);
    }
  }

  .empty-state {
    text-align: center;
    padding: 80px 20px 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), transform 200ms cubic-bezier(0.23, 1, 0.32, 1);

    @starting-style {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  .nearby-viewport {
    position: absolute;
    inset: 0;
    z-index: var(--z-overlay);
    width: 100%;
    background: var(--bg);
    transform: translate3d(100%, 0, 0);
  }

  /* Keep the map mounted without painting it over another tab on WebKit. */
  .nearby-viewport.behind-tab { visibility: hidden; }

  .nearby-preview-shell { min-height: 100%; background: var(--bg); }
  .nearby-preview-header { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; gap: 12px; align-items: center; padding: calc(12px + env(safe-area-inset-top)) 16px 12px; border-bottom: 1px solid var(--border); }
  .nearby-preview-header > span, .nearby-preview-header i, .nearby-preview-header b, .nearby-preview-search, .nearby-preview-card { display: block; border-radius: 10px; background: var(--surface-emphasis); }
  .nearby-preview-header > span { width: 44px; height: 44px; }.nearby-preview-header div { display: grid; gap: 6px; }.nearby-preview-header i { width: 56px; height: 10px; }.nearby-preview-header b { width: 176px; max-width: 100%; height: 19px; }
  .nearby-preview-map { height: clamp(176px, 27dvh, 270px); background: var(--surface-emphasis); }.nearby-preview-search { height: 46px; margin: 12px 16px; }.nearby-preview-card { height: 106px; margin: 8px 16px; }.nearby-load-fallback { display: grid; place-content: center; gap: 12px; padding: 24px; text-align: center; }.nearby-load-fallback p { margin: 0; }.nearby-load-fallback button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: var(--accent); color: var(--text-on-accent); font: inherit; font-weight: 700; }

  .nearby-dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 17px;
    height: 17px;
    color: var(--text-ghost);
    transition: color 0.15s ease, transform 0.15s ease;
  }

  .nearby-dot.active {
    color: var(--text);
    transform: scale(1.08);
  }

  .nearby-dot svg { width: 100%; height: 100%; }

  .empty-page-chrome {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(16px + env(safe-area-inset-top, 0px)) 0 6px;
  }

  .empty-page-title {
    margin: 0;
    font-family: 'Neue Machina', sans-serif;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text);
  }

  .empty-header-actions {
    display: flex;
    align-items: center;
  }

  .empty-header-action {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-right: -4px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }

  .empty-header-action:hover { background: var(--accent-subtle); }
  .empty-header-action:active { transform: scale(0.965); opacity: 0.9; }
  .empty-header-action svg { width: 24px; height: 24px; }

  .empty-illustration {
    width: 90px;
    height: 90px;
    margin-bottom: 8px;
  }

  .empty-illustration img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .empty-state p {
    font-size: 15px;
    color: var(--text-secondary);
    max-width: 240px;
  }

  .empty-cta {
    margin-top: 8px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: var(--accent);
    color: var(--text-on-accent);
    border: none;
    padding: 14px 24px;
    border-radius: var(--radius-sm);
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    -webkit-tap-highlight-color: transparent;
    transition: transform 150ms ease, box-shadow 150ms ease;
  }

  .empty-cta:hover {
    transform: translateY(-1px);
    box-shadow: 0 4px 12px color-mix(in oklch, var(--accent) 25%, transparent);
  }

  .empty-cta:active {
    transform: translateY(0);
  }

  @media (prefers-reduced-motion: reduce) {
    .empty-state {
      transition: opacity 160ms ease;
      transform: none;
    }
  }



  .attribution {
    text-align: center;
    padding: 20px;
    font-size: 11px;
    color: var(--text-muted);
    max-width: var(--layout-max-width, 480px);
    margin-left: auto;
    margin-right: auto;
  }

  .attribution a {
    color: var(--text-muted);
    text-decoration: underline;
  }

  .warning-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 20px;
    padding: 10px 12px;
    background: var(--color-warning-subtle);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-sm);
    color: var(--color-warning);
    font-size: 13px;
  }

  :global(.surface-control.warning-dismiss) {
    color: var(--color-warning);
  }

  @keyframes hint-slide-in {
    0% {
      transform: translateX(-50%) translateY(20px);
      opacity: 0;
    }
    60% {
      transform: translateX(-50%) translateY(-2px);
      opacity: 1;
    }
    100% {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
  }

  /* ── Tablet breakpoint ── */
  @media (min-width: 768px) {
    :global(:root) {
      --layout-max-width: 820px;
      --page-gutter: 24px;
    }

  }

  @media (prefers-reduced-motion: reduce) {
    .page-dot-indicator {
      transition: none;
      transform: translate(-50%, 0);
    }
  }
</style>
