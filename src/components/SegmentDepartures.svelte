<script lang="ts">
  import type { Page, Segment } from "../types/page";
  import type { SegmentHealth } from "../types/deviation";
  import { departureStore, makeDepartureStatusKey, type Departure, type DepartureStatus } from "../stores/departureStore.svelte";
import { getPages, getActivePageId } from "../stores/pageStore.svelte";
  import { transitService } from "../providers/init";
  import { toEntityId } from "../lib/departureConverter";
  import { formatDepartureTime } from "../lib/departureDisplay";
  import { buildDepartureBoardGroups, resolveDepartureBoardSnapshot } from "../lib/departureBoardModel";
  import { onMount, onDestroy, tick } from "svelte";
  import { isDistanceReliable, loadGrantedLocation, subscribeToLocation } from "../services/geo";
  import { getT } from "../stores/localeStore.svelte";
  import gsap from 'gsap';

  import DepartureRow from "./DepartureRow.svelte";
  import JourneyCard from "./JourneyCard.svelte";
  import type { SavedJourneyAction } from "../lib/savedJourneyLifecycle";
  import { getSettings } from "../stores/settingsStore.svelte";
  import { cleanStopName as stopLabel } from "../lib/stopName";
  import { prefetchFeatureDiscovery } from "../services/featureDiscoverySession";
  import { chevronLeft, chevronRight, settingsGear, mapIcon, editPencil, cloudRain, cloudSnow, cloudLightning, slLogo } from "../icons/departureIcons";
  import MapViewer from "./MapViewer.svelte";
  import { getDisruptionDisplay } from "./segmentUtils";
  import { getLocale } from "../stores/localeStore.svelte";
  import { disruptionType } from "../lib/disruptionType";
  import type { StationAlert } from "../types/deviation";
  import type { SavedCardActionId } from "../lib/savedCardActions";
  import StationNoticeBar from "./StationNoticeBar.svelte";
  import SavedCardActionsSheet from './SavedCardActionsSheet.svelte';
  import { dismissedStore } from "../stores/dismissedStore.svelte";
  import { getWeatherForStations } from "../services/weatherCache";
  import { resolveTheme, type ResolvedTheme } from "../themes";
  import { getShareCard } from "../services/shareCard";
  import { shareIntent, shareUrl, copyShareLink } from "../services/shareLink";
  import { intentFromJourney, intentFromSegment, type ShareIntent } from "../lib/shareModel";
  import type { ShareCardData, DepartureShareData, JourneyShareData, JourneyLegShareData, JourneyConnectionShareData } from "../lib/shareImageRenderer";
  import { openSlTickets } from "../lib/openSlTickets";
  import stationPhoto from '../assets/radhuset.webp';
  import NearbyHomePreview from './NearbyHomePreview.svelte';
  import type { NearbySession } from '../services/nearbySession';
  import type { TransitStopSearchResult } from '../providers/types';

  let {
    page,
    preview = false,
    deviationHealthBySegment = new Map<string, SegmentHealth>(),
    deviationStationAlerts = [] as StationAlert[],
    openFeatureSheet = null,
    onSwitchPage,
    onEditToggle,
    onOpenSettings,
    onQuickAdd,
    onScroll,
    onJourneyAction,
    onSavedCardAction,
    onMoveSegment,
    nearbySession = null,
    nearbyPreviewActive = false,
    onOpenNearby,
    onSelectNearbyStation,
  }: {
    page: Page;
    preview?: boolean;
    deviationHealthBySegment?: Map<string, SegmentHealth>;
    deviationStationAlerts?: StationAlert[];
    openFeatureSheet?: ((segment: Segment) => void) | null;
    onSwitchPage?: (pageId: string) => void;
    onEditToggle?: () => void;
    onOpenSettings?: () => void;
    onQuickAdd?: () => void;
    onScroll?: () => void;
    onJourneyAction?: (segmentId: string, action: SavedJourneyAction) => void;
    onSavedCardAction?: (segment: Segment, action: SavedCardActionId) => void;
    onMoveSegment?: (segment: Segment, pageId: string) => void;
    nearbySession?: NearbySession | null;
    nearbyPreviewActive?: boolean;
    onOpenNearby?: () => void;
    onSelectNearbyStation?: (stop: TransitStopSearchResult) => void;
  } = $props();

let activePageId = $derived(getActivePageId());
let pages = $derived(getPages());

  let departureData = $state<Map<string, Departure[]>>(new Map());
  let departureStatuses = $state<Map<string, DepartureStatus>>(new Map());
  let stopDeviationsMap = $state<Map<string, any[]>>(new Map());
  let now = $state(Date.now());
  let expandedSegmentId = $state<string | null>(null);
  let expandedPageId = $state<string | null>(null);
  let expandedStopLists = $state<Set<string>>(new Set());
  let isLoading = $state(false);
  let userLocation = $state<[number, number] | null>(null);
  let locationRequestInFlight = $state(false);
  let showMap = $state(false);
  let t = $derived(getT());
  let settings = $derived(getSettings());
  let walkingEtaActive = $derived(
    (settings.locationServicesEnabled ?? false) && (settings.walkingEtaEnabled ?? false),
  );
  let activeActionSegment = $state<Segment | null>(null);
  let actionTrigger = $state<HTMLElement | null>(null);

  // Weather per station (for station grouping header)
  let stationWeather = $state<Map<string, string | null>>(new Map());
  let segmentWeather = $state<Map<string, string | null>>(new Map());
  let weatherGeneration = 0;

  $effect(() => {
    if (preview) return;
    const generation = ++weatherGeneration;
    const segmentsWithCoords = (page.segments ?? []).filter((segment) => segment.fromStop.coord);
    if (segmentsWithCoords.length === 0) {
      stationWeather = new Map();
      segmentWeather = new Map();
      return;
    }

    void getWeatherForStations(segmentsWithCoords.map((segment) => ({
      id: segment.id,
      lat: segment.fromStop.coord![0],
      lon: segment.fromStop.coord![1],
    }))).then((weather) => {
      if (generation !== weatherGeneration) return;
      segmentWeather = weather;
      const byStation = new Map<string, string | null>();
      for (const segment of segmentsWithCoords) {
        byStation.set(segment.fromStop.name, weather.get(segment.id) ?? null);
      }
      stationWeather = byStation;
    });
  });

  function weatherIconForSymbol(symbol: string | null): string | null {
    if (symbol === 'rain') return cloudRain;
    if (symbol === 'snow') return cloudSnow;
    if (symbol === 'thunder') return cloudLightning;
    return null;
  }



  const STORE_UNSUBSCRIBERS: Array<() => void> = [];
  const ACTIVE_UNSUBSCRIBERS: Array<() => void> = [];
  let clockTimer: ReturnType<typeof setInterval> | null = null;
  let mounted = $state(false);
  let activeLifecycleStarted = false;
  let depListEl: HTMLDivElement | undefined = $state();
  let hasAnimatedStagger = $state(false);
  let segmentDepsGeneration = 0;

  let departureSegments = $derived((page.segments ?? []).filter((segment) => !segment.journeyMeta));
  let allDeparturesUnavailable = $derived(
    departureSegments.length > 0 && departureSegments.every((segment) => {
      const status = departureStatuses.get(makeDepartureStatusKey(
        segment.fromStop.siteId,
        segment.line,
        segment.direction.code,
      ));
      return status?.freshness === 'unavailable';
    }),
  );
  $effect(() => {
    if (preview) {
      expandedSegmentId = null;
      expandedStopLists = new Set();
      return;
    }
    const nextPageId = page.id;
    if (expandedPageId !== null && expandedPageId !== nextPageId) {
      expandedSegmentId = null;
      expandedStopLists = new Set();
    }
    expandedPageId = nextPageId;
  });

  function setStopsExpanded(segmentId: string, showAll: boolean) {
    const next = new Set(expandedStopLists);
    if (showAll) next.add(segmentId);
    else next.delete(segmentId);
    expandedStopLists = next;
  }

  function toggleExpanded(segmentId: string) {
    const opening = expandedSegmentId !== segmentId;
    expandedSegmentId = opening ? segmentId : null;
    if (!opening) {
      const next = new Set(expandedStopLists);
      next.delete(segmentId);
      expandedStopLists = next;
      return;
    }

    void tick().then(() => {
      const card = Array.from(depListEl?.querySelectorAll<HTMLElement>('[data-segment-id]') ?? [])
        .find((element) => element.dataset.segmentId === segmentId);
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }

  function openSavedCardActions(segment: Segment, trigger?: HTMLElement) {
    activeActionSegment = segment;
    actionTrigger = trigger ?? null;
    void warmShareCard(segment).catch(() => {});
  }

  function closeSavedCardActions() {
    activeActionSegment = null;
    actionTrigger = null;
  }

  function handleSavedCardAction(action: SavedCardActionId) {
    if (!activeActionSegment) return;
    const segment = activeActionSegment;
    closeSavedCardActions();
    if (action === 'share') {
      void shareSegment(segment).catch(() => {});
      return;
    }
    onSavedCardAction?.(segment, action);
  }

  function currentShareTheme(): ResolvedTheme {
    const preference = settings.theme ?? 'system';
    const media = typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    return resolveTheme(preference, media?.matches ?? false);
  }

  function buildDepartureShareData(segment: Segment, departure: Departure | undefined, nowMs: number): DepartureShareData | null {
    const intent = intentFromSegment(segment);
    if (!intent) return null;
    return {
      kind: 'departure',
      line: intent.line,
      lineName: departure?.lineName ?? segment.line,
      destination: intent.direction,
      stop: intent.stop,
      transportType: intent.transportType,
      timeLabel: departure?.time ?? '',
      // expectedAt = SL-normalized absolute epoch (realtime expected, else scheduled), see slApi.ts getDepartures.
      departureTime: departure?.expectedAt,
      countdownLabel: departure ? formatDepartureTime(departure, nowMs) : undefined,
      predicted: departure?.predicted,
      labels: {
        departs: t.shareDeparts ?? 'Departs',
        predicted: t.sharePredicted ?? 'Predicted',
        late: t.shareLate ?? '{n} min late',
      },
    };
  }

  function buildJourneyShareData(segment: Segment): JourneyShareData | null {
    const meta = segment.journeyMeta;
    if (!meta) return null;
    const intent = intentFromJourney(meta);
    if (!intent) return null;
    const firstLeg = meta.legs[0];
    const lastLeg = meta.legs[meta.legs.length - 1];
    const legs: JourneyLegShareData[] = meta.legs.map((leg) => ({
      transportType: leg.transportType,
      line: leg.line,
      platformPosition: leg.platformPosition,
      directionName: leg.directionName,
      originName: leg.originName,
      destName: leg.destName,
      departureTime: leg.departureTime,
      arrivalTime: leg.arrivalTime,
      durationMin: leg.durationMin,
    }));
    const connections: JourneyConnectionShareData[] | undefined = meta.connections?.map((c) => ({
      kind: c.kind,
      durationMin: c.durationMin,
      beforeLegIndex: c.beforeLegIndex,
    }));
    return {
      kind: 'journey',
      originLabel: meta.originLabel,
      destLabel: meta.destLabel,
      departureTime: meta.departureTime ?? firstLeg?.departureTime ?? 0,
      arrivalTime: meta.arrivalTime ?? lastLeg?.arrivalTime ?? 0,
      durationMin: meta.totalDurationMin,
      transfers: meta.transfers,
      legs,
      connections,
      labels: {
        duration: t.shareDuration ?? 'Duration {n} min',
        transfer: t.transfer ?? 'transfer',
        transfers: t.transfers ?? 'transfers',
        direct: t.direct ?? 'Direct',
        front: t.journeyPlatformFront ?? 'Front',
        middle: t.journeyPlatformMiddle ?? 'Middle',
        back: t.journeyPlatformBack ?? 'Back',
        walk: t.shareWalk ?? 'Walk {n} min',
        change: t.shareChange ?? 'Change {n} min',
        arrives: t.shareArrives ?? 'Arrives',
        andMore: t.shareAndMore ?? '+{n} more',
        towards: t.shareTowards ?? 'towards {dir}',
      },
    };
  }

  function buildShareCardData(segment: Segment, departure: Departure | undefined): ShareCardData | null {
    if (segment.journeyMeta) return buildJourneyShareData(segment);
    return buildDepartureShareData(segment, departure, now);
  }

  function shareIntentFor(segment: Segment): ShareIntent | null {
    if (segment.journeyMeta) return intentFromJourney(segment.journeyMeta);
    return intentFromSegment(segment);
  }

  async function shareSegment(segment: Segment, departure?: Departure): Promise<void> {
    const intent = shareIntentFor(segment);
    const data = buildShareCardData(segment, departure);
    if (!intent || !data) return;
    const outcome = await shareIntent(intent, data, currentShareTheme());
    if (outcome === 'unsupported') {
      await copyShareLink(intent);
    }
  }

  async function warmShareCard(segment: Segment): Promise<void> {
    const data = buildShareCardData(segment, undefined);
    if (!data) return;
    await getShareCard(data, currentShareTheme());
  }

  function handleMoveSegment(pageId: string) {
    if (!activeActionSegment) return;
    const segment = activeActionSegment;
    closeSavedCardActions();
    onMoveSegment?.(segment, pageId);
  }

  const PREFETCH_SEGMENT_COUNT = 2;

  async function prefetchForSegment(segment: Segment) {
    void transitService.prefetchStopSequence(
      toEntityId(segment.fromStop.siteId),
      segment.direction.destination,
      segment.line,
      segment.direction.code,
    ).catch(() => {});

    try {
      const coords = segment.fromStop.coord;
      if (!coords || coords.length < 2) return;
      const lat = coords[0];
      const lon = coords[1];
      if (settings.afterworkVenuesEnabled) {
        const types = settings.afterworkTypes && settings.afterworkTypes.length ? settings.afterworkTypes : ['beer'];
        if (types.includes('beer')) {
          void prefetchFeatureDiscovery({ lat, lon, mode: 'beer' }).catch(() => {});
        }
        if (types.includes('wine') || types.includes('cocktail')) {
          void prefetchFeatureDiscovery({ lat, lon, mode: 'wineCocktail' }).catch(() => {});
        }
      }
      if (settings.eventsEnabled) {
        void prefetchFeatureDiscovery({ lat, lon, mode: 'events' }).catch(() => {});
      }
    } catch (e) {
    }
  }

  let segmentDeps = $state<Map<string, Departure[]>>(new Map());
  let segmentSleeping = $state<Map<string, { isSleeping: boolean; nextTime: string | null }>>(new Map());

  let boardGroups = $derived.by(() => buildDepartureBoardGroups({
    segments: page.segments ?? [],
    departureData,
    sleepingBySegment: segmentSleeping,
    sortMode: settings.sortMode ?? 'time',
    groupingMode: settings.groupingMode ?? 'none',
    groupSleeping: settings.groupSleeping,
    userLocation,
    deviationHealthBySegment,
    stopDeviationsMap,
    disruptionSeverityThreshold: settings.disruptionSeverityThreshold,
    locale: getLocale(),
    labels: {
      disrupted: t.sectionDisrupted,
      sleeping: t.sleeping,
      transport: {
        bus: t.transportBus,
        train: t.transportTrain,
        metro: t.transportMetro,
        tram: t.transportTram,
        boat: t.transportBoat,
      },
    },
  }));
  let homeSegment = $derived(page.segments.find((segment) => segment.fromStop.coord) ?? page.segments[0] ?? null);
  let homeDepartures = $derived(homeSegment ? segmentDeps.get(homeSegment.id) ?? [] : []);

  async function loadSegmentDeps() {
    const generation = ++segmentDepsGeneration;
    const segs = [...(page.segments ?? [])];
    const snapshot = await resolveDepartureBoardSnapshot({
      segments: segs,
      departureData,
      transit: transitService,
    });

    // A slower request started before the latest departure update must never
    // replace the newer snapshot and make cards jump backwards.
    if (generation !== segmentDepsGeneration) return;
    segmentDeps = snapshot.departuresBySegment;
    segmentSleeping = snapshot.sleepingBySegment;
  }

  $effect(() => {
    if (preview || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const count = [...segmentDeps.values()].reduce((a, b) => a + b.length, 0);
    if (!depListEl || count === 0 || hasAnimatedStagger) return;
    const cards = depListEl.querySelectorAll('.departure-card, .journey-card');
    if (cards.length === 0) return;
    hasAnimatedStagger = true;
    gsap.fromTo(
      cards,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out', stagger: 0.04, clearProps: 'transform,opacity' },
    );
  });

  $effect(() => {
    page.id;
    departureData;
    if (preview) {
      const snapshot = new Map<string, Departure[]>();
      for (const segment of page.segments ?? []) {
        const key = `${segment.fromStop.siteId}|${segment.line}|${segment.direction.code}`;
        snapshot.set(segment.id, departureData.get(key) ?? []);
      }
      segmentDeps = snapshot;
      return;
    }
    loadSegmentDeps().catch((e) => console.error('loadSegmentDeps failed', e));
  });

  function formatSubsequent(deps: Departure[]): string | null {
    const subsequent = deps.slice(1, 4);
    if (!subsequent.length) return null;
    return subsequent
      .map((d) => d.time)
      .filter(Boolean)
      .join(" · ");
  }

  function stopClockTimer() {
    if (!clockTimer) return;
    clearInterval(clockTimer);
    clockTimer = null;
  }

  function startClockTimer() {
    stopClockTimer();
    now = Date.now();
    clockTimer = setInterval(() => {
      now = Date.now();
    }, 5_000);
  }

  function startActiveLifecycle() {
    if (!mounted || preview || activeLifecycleStarted) return;
    activeLifecycleStarted = true;
    ACTIVE_UNSUBSCRIBERS.push(
      subscribeToLocation((snapshot) => {
        userLocation = walkingEtaActive && isDistanceReliable(200, snapshot.accuracy)
          ? snapshot.position
          : null;
        locationRequestInFlight = walkingEtaActive && snapshot.isLoading;
      }),
    );
    if (walkingEtaActive) void loadGrantedLocation();
    startClockTimer();
    try {
      const initial = (page.segments ?? []).slice(0, PREFETCH_SEGMENT_COUNT);
      for (const seg of initial) prefetchForSegment(seg);
    } catch (e) {}
  }

  function stopActiveLifecycle() {
    if (!activeLifecycleStarted) return;
    activeLifecycleStarted = false;
    ACTIVE_UNSUBSCRIBERS.splice(0).forEach((unsubscribe) => unsubscribe());
    stopClockTimer();
    userLocation = null;
    locationRequestInFlight = false;
  }

  onMount(() => {
    STORE_UNSUBSCRIBERS.push(
      departureStore.subscribe((data) => {
        departureData = data;
      }),
    );
    STORE_UNSUBSCRIBERS.push(
      departureStore.stopDeviations.subscribe((data) => {
        stopDeviationsMap = data;
      }),
    );
    STORE_UNSUBSCRIBERS.push(
      departureStore.status.subscribe((data) => {
        departureStatuses = data;
      }),
    );
    STORE_UNSUBSCRIBERS.push(
      departureStore.isLoading.subscribe((val) => (isLoading = val)),
    );
    mounted = true;
    startActiveLifecycle();
  });

  $effect(() => {
    preview;
    if (preview) stopActiveLifecycle();
    else startActiveLifecycle();
  });

  onDestroy(() => {
    STORE_UNSUBSCRIBERS.forEach((fn) => fn());
    stopActiveLifecycle();
  });
</script>

<div class="departures-view" class:viola={settings.design === 'viola'} aria-hidden={preview ? "true" : undefined} inert={preview ? true : undefined}>
  <!-- Page nav header -->
  <header class="page-chrome" style:--station-photo={`url("${stationPhoto}")`}>
    {#if settings.design === 'viola'}
    <div class="hero-brand" aria-label="Nästa"><svg viewBox="0 0 32 24" fill="none" aria-hidden="true"><path d="m3 4 8 8-8 8m8-16 8 8-8 8" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>nästa</span></div>
    <div class="hero-copy">
      <h1 class="page-title">{t.violaGreeting}<br><span>{t.violaGreetingAccent}</span></h1>
      <p>{t.violaSubtitle}</p>
      <div class="hero-page-tabs" role="group" aria-label={settings.language === 'sv' ? 'Sparade vyer' : 'Saved views'}>
        {#each pages as savedPage (savedPage.id)}
          <button type="button" class:current={savedPage.id === activePageId} aria-pressed={savedPage.id === activePageId} onclick={() => onSwitchPage?.(savedPage.id)}>{savedPage.name}</button>
        {/each}
        {#if onQuickAdd}<button type="button" class="hero-add-page" onclick={onQuickAdd} aria-label={t.addSegment}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg></button>{/if}
      </div>
    </div>
    {:else}
      <h1 class="page-title">{page.name}</h1>
    {/if}
    <div class="header-actions">
      {#if settings.design === 'viola'}
        <details class="hero-tools">
          <summary aria-label={t.violaMoreActions}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></summary>
          <div class="hero-tools-menu">
            <button type="button" onclick={() => openSlTickets()}><svg viewBox="0 0 470.42 372.62" fill="none" aria-hidden="true">{@html slLogo}</svg>{t.openTickets}</button>
            <button type="button" onclick={() => showMap = true}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html mapIcon}</svg>{t.networkMap}</button>
            {#if onEditToggle}<button type="button" onclick={onEditToggle}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html editPencil}</svg>{t.managePages}</button>{/if}
          </div>
        </details>
      {:else}
      <!--
        SL tickets. iOS: SL registers the `sl://` custom scheme (confirmed by
        testing on a physical iPhone). The active-ticket path /privat/min-biljett
        is NOT a verified Universal Link (AASA only declares voucher-code + /lana/*),
        so we use a custom-scheme attempt with a web fallback — see openSlTickets.ts
        for details. Android: App Links handle https://sl.se/… directly, so no
        custom scheme needed there.
      -->
      <button class="header-icon-btn sl-ticket-btn" onclick={() => openSlTickets()} aria-label={t.openTickets}>
        <svg class="sl-logo" viewBox="0 0 470.42 372.62" fill="none">
          {@html slLogo}
        </svg>
      </button>
      <button class="header-icon-btn" onclick={() => showMap = true} aria-label={t.networkMap ?? t.mapViewerLabel}>
        <svg viewBox="0 0 24 24" fill="none">
          {@html mapIcon}
        </svg>
      </button>
      {#if onEditToggle}
      <button class="header-icon-btn" onclick={onEditToggle} aria-label={t.managePages ?? 'Manage pages'}>
        <svg viewBox="0 0 24 24" fill="none">
          {@html editPencil}
        </svg>
      </button>
      {/if}
      {/if}
      {#if onOpenSettings}
      <button class="header-icon-btn" onclick={onOpenSettings} aria-label={t.settings}>
        <svg viewBox="0 0 24 24" fill="none">
          {@html settingsGear}
        </svg>
      </button>
      {/if}
    </div>
  </header>

  <MapViewer isOpen={showMap} onOpen={() => showMap = true} onClose={() => showMap = false} mapSrc="{import.meta.env.BASE_URL}SL_railway_map.svg" />

  {#if (page.segments ?? []).length === 0}
    <div class="empty-segments">
      <svg class="empty-illustration" viewBox="0 0 80 80" fill="none">
        <rect x="15" y="20" width="50" height="40" rx="4" stroke="currentColor" stroke-width="2"/>
        <path d="M25 35h20M25 45h15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <h2>{t.noSegments}</h2>
      <p>{t.noSegmentsDesc}</p>
      <button class="empty-cta" onclick={onQuickAdd ?? onEditToggle}>
        <span>{t.add}</span>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M10 4v12M4 10h12"/>
        </svg>
      </button>
    </div>
  {:else}
    <!-- Station facility notices: collapsed ambient bar, expands inline -->
    <StationNoticeBar alerts={deviationStationAlerts} {t} />

      {@const sections = [
        { key: 'departures', title: t.departuresSection ?? 'Avgångar', description: '', groups: boardGroups.departures.groups },
        { key: 'journeys', title: t.journeysSection ?? 'Resor', description: t.journeysSectionDesc ?? 'Visar nästa bästa resa till din destination.', groups: boardGroups.journeys.groups },
      ]}

    <!-- Departure list -->
    <div class="card-list" bind:this={depListEl} onscroll={onScroll} aria-busy={isLoading}>
      {#each sections as section (section.key)}
        {#if section.groups.length > 0 && (settings.design !== 'viola' || section.groups.some((group) => group.items.length > 0))}
          <section class="content-section" class:journey-section={section.key === 'journeys'} data-testid="content-section" aria-labelledby="section-{section.key}">
            <header class="content-section-heading">
              <div>
                <h2 id="section-{section.key}">{settings.design === 'viola' ? (section.key === 'departures' ? t.violaSavedDepartures : t.violaSavedJourneys) : section.title}</h2>
                {#if section.description}<p>{section.description}</p>{/if}
              </div>
              <span class="section-count">{section.groups.reduce((count, group) => count + group.items.length, 0)}</span>
            </header>
      {#each section.groups as group (group.label ?? 'all')}
        {#if group.label}
          <div class="section-label">
            {group.label}
            {#if section.key === 'departures' && settings.groupingMode === 'station'}
              {@const ws = stationWeather.get(group.label) ?? null}
              {@const wi = weatherIconForSymbol(ws)}
              {#if wi}
                <svg viewBox="0 0 24 24" fill="none" class="section-weather" aria-label={ws === 'rain' ? 'Rain' : ws === 'snow' ? 'Snow' : 'Thunder'}>
                  <g>{@html wi}</g>
                </svg>
              {/if}
            {/if}
          </div>
        {/if}
        {#each group.items as item, itemIndex (item.segment.id)}
          {@const deps = segmentDeps.get(item.segment.id) ?? []}
          {@const sleepInfo = segmentSleeping.get(item.segment.id) ?? { isSleeping: false, nextTime: null }}
          {@const departure = deps[0]}
          {@const subsequent = formatSubsequent(deps)}
          {@const hasDeparture = deps.length > 0 && !!departure}
          {@const primaryDepartureText = hasDeparture ? formatDepartureTime(departure, now) : ""}
          {@const health = deviationHealthBySegment.get(item.segment.id)}
          {@const rawSiteDevs = stopDeviationsMap.get(item.segment.fromStop.siteId) || []}
          {@const disruptionDisplay = getDisruptionDisplay(rawSiteDevs, health, settings.disruptionSeverityThreshold, getLocale(), item.segment.line, departure?.deviations, item.segment.fromStop.siteId)}
          {@const severity = disruptionDisplay.severity}
          {@const disruptionScope = disruptionDisplay.scope}
          {@const displayDevs = disruptionDisplay.messages.filter((d) => !dismissedStore.isMessageDismissed(d.message))}
          {@const hasDisruption = displayDevs.length > 0}
          {@const isExpanded = expandedSegmentId === item.segment.id}
          {@const isExpandable = true}
          {@const topDevMessage = displayDevs[0]?.message ?? ""}
          {@const topDevType = topDevMessage ? disruptionType(topDevMessage) : "general"}

          {#if item.segment.journeyMeta}
            <JourneyCard
              journeyMeta={item.segment.journeyMeta}
              segmentId={item.segment.id}
              now={now}
              isExpanded={isExpanded}
              ontoggle={() => toggleExpanded(item.segment.id)}
              onAction={(action) => onJourneyAction?.(item.segment.id, action)}
              onLongPress={(trigger) => openSavedCardActions(item.segment, trigger)}
              onMoreActions={(trigger) => openSavedCardActions(item.segment, trigger)}
              onShare={() => shareSegment(item.segment)}
              moreActionsLabel={t.moreActionsForJourney?.replace('{destination}', item.segment.journeyMeta.destLabel) ?? `More actions for journey to ${item.segment.journeyMeta.destLabel}`}
            />
          {:else}
            <DepartureRow
              segment={item.segment}
              segmentId={item.segment.id}
              featured={settings.design === 'viola' && !nearbySession && section.key === 'departures' && itemIndex === 0}
              {departure}
              status={departureStatuses.get(makeDepartureStatusKey(item.segment.fromStop.siteId, item.segment.line, item.segment.direction.code))}
              onRetry={() => departureStore.retrySegment({
                siteId: item.segment.fromStop.siteId, stopName: item.segment.fromStop.name,
                line: item.segment.line, direction_code: item.segment.direction.code,
              })}
              {subsequent}
              {hasDeparture}
              {primaryDepartureText}
              siteDevs={displayDevs}
              {isExpanded}
              {isExpandable}
              {topDevMessage}
              {topDevType}
              {userLocation}
              locationRequestInFlight={walkingEtaActive ? locationRequestInFlight : false}
              walkingEtaEnabled={walkingEtaActive}
              {openFeatureSheet}
              {t}
              {severity}
              {disruptionScope}
              isSleeping={sleepInfo.isSleeping}
              nextDepartureTime={sleepInfo.nextTime}
              {now}
              weatherSymbol={segmentWeather.get(item.segment.id) ?? null}
              ontoggle={() => toggleExpanded(item.segment.id)}
              onprefetch={() => prefetchForSegment(item.segment)}
              groupingMode={settings.groupingMode}
              showAllStops={expandedStopLists.has(item.segment.id)}
              onShowAllStopsChange={(showAll) => setStopsExpanded(item.segment.id, showAll)}
              onLongPress={(trigger) => openSavedCardActions(item.segment, trigger)}
              onMoreActions={(trigger) => openSavedCardActions(item.segment, trigger)}
              onShare={() => shareSegment(item.segment, departure)}
              moreActionsLabel={(t.moreActionsForDeparture ?? 'More actions for departure {line} from {stop}')
                .replace('{line}', item.segment.line)
                .replace('{stop}', item.segment.fromStop.name)}
            />
          {/if}
        {/each}
      {/each}
          </section>
        {/if}
      {/each}

      {#if !allDeparturesUnavailable && (page.segments ?? []).length > 0 && !isLoading && [...segmentDeps.values()].every((d) => d.length === 0) && [...segmentSleeping.values()].every(s => !s.isSleeping)}
        <div class="empty-state">
          <div class="no-departure">—</div>
            <p class="empty-text">{t.noDeparturesAvailable}</p>
        </div>
      {/if}
      {#if onQuickAdd}
        <button class="quick-add-card" onclick={onQuickAdd}>
          + {t.add}
        </button>
      {/if}
  </div>
  {/if}

  {#if settings.design === 'viola' && nearbySession && page.segments.length > 0}
    <NearbyHomePreview
      active={nearbyPreviewActive && !preview}
      session={nearbySession}
      anchorStop={homeSegment?.fromStop ?? null}
      {homeSegment}
      {homeDepartures}
      onOpenNearby={onOpenNearby ?? (() => {})}
      onSelectStation={onSelectNearbyStation ?? (() => {})}
    />
  {/if}

  <SavedCardActionsSheet
    isOpen={Boolean(activeActionSegment)}
    segment={activeActionSegment}
    {pages}
    currentPageId={activePageId}
    trigger={actionTrigger}
    onClose={closeSavedCardActions}
    onAction={handleSavedCardAction}
    onMove={handleMoveSegment}
  />


  {#if settings.design === 'viola'}
    <a class="photo-credit" href="https://commons.wikimedia.org/wiki/File:R%C3%A5dhuset_metro_station_in_August_2019.jpg" target="_blank" rel="noopener">Foto: Frank Schulenburg / CC BY-SA 4.0</a>
  {/if}
</div>

<style>
  .departures-view {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .page-chrome {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(16px + env(safe-area-inset-top, 0px)) 0 6px;
  }
  .header-icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: none;
    background: transparent;
    color: var(--text);
    cursor: pointer;
    border-radius: 50%;
    margin-right: -8px;
    -webkit-tap-highlight-color: transparent;
    transition: background 0.15s, transform 0.12s ease;
  }
  .header-actions {
    display: flex;
    align-items: center;
    gap: 0;
  }
  .header-actions .header-icon-btn {
    margin-right: -4px;
  }
  .header-icon-btn:hover {
    background: var(--accent-subtle);
  }
  .header-icon-btn:active {
    transform: scale(0.965);
    opacity: 0.9;
  }
  .header-icon-btn svg {
    width: 24px;
    height: 24px;
  }
  .header-icon-btn .sl-logo {
    width: 30.5px;
    height: 24px;
  }
  /* SL ticket button is phone-only via Nästa's existing <768px breakpoint.
     Known trade-off: an iPhone in landscape whose CSS viewport crosses 768px
     (e.g. 932px) uses the tablet/desktop layout treatment, so the icon hides
     there. Accepted — no UA sniffing, no second responsive system. */
  .sl-ticket-btn {
    display: none;
  }
  @media (max-width: 767px) {
    .sl-ticket-btn {
      display: flex;
    }
  }



  .section-label {
    padding: 12px 0 4px;
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--text-muted);
  }
  .section-weather {
    display: inline-flex;
    width: 14px;
    height: 14px;
    margin-left: 6px;
    vertical-align: middle;
    color: var(--text-secondary);
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex-shrink: 0;
  }

  .page-title {
    font-family: 'Neue Machina', sans-serif;
    font-size: 30px;
    font-weight: 900;
    color: var(--text);
    letter-spacing: -1px;
    margin: 0;
    line-height: 1.15;
    padding-bottom: 2px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .card-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 0 calc(24px + env(safe-area-inset-bottom, 0px));
    flex: 1;
    overflow-y: auto;
    touch-action: pan-y pinch-zoom;
  }

  .content-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .content-section + .content-section {
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid var(--border);
  }

  .content-section-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    padding: 0 0 2px;
  }

  .content-section-heading h2 {
    margin: 0;
    color: var(--text);
    font-size: 16px;
    font-weight: 800;
    letter-spacing: -0.01em;
  }

  .content-section-heading p {
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: 11px;
  }

  .section-count {
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .quick-add-card {
    width: 100%;
    padding: 14px 16px;
    border: 1.5px dashed var(--accent);
    border-radius: 14px;
    background: transparent;
    color: var(--accent);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    transition: background 150ms ease;
    -webkit-tap-highlight-color: transparent;
    margin-top: 4px;
  }
  .quick-add-card:active {
    background: color-mix(in oklch, var(--accent) 10%, transparent);
  }

  .empty-state {
    text-align: center;
    padding: 48px 24px;
  }
  .empty-text {
    margin: 16px 0 0;
    font-size: 14px;
    color: var(--text-muted);
  }
  .no-departure {
    font-family: 'Neue Machina', sans-serif;
    font-size: 48px;
    font-weight: 300;
    color: var(--text-ghost);
    letter-spacing: 0;
    line-height: 1;
  }



  .section-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.09em;
    padding: 12px 0 6px;
  }

  .empty-segments {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 40px 20px;
    gap: 16px;
  }

  .empty-illustration {
    width: 64px;
    height: 64px;
    color: var(--text-ghost);
  }

  .empty-segments h2 {
    font-family: 'Neue Machina', sans-serif;
    font-size: 22px;
    font-weight: 700;
    color: var(--text);
    letter-spacing: -0.02em;
  }

  .empty-segments p {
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
    border-radius: 8px;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
  }

  .empty-cta svg {
    width: 18px;
    height: 18px;
  }

  /* ── Tablet: multi-column segments ── */
  @media (min-width: 768px) {
    .content-section {
      min-width: 0;
      position: relative;
    }

    .content-section + .content-section {
      margin-top: 0;
      padding-top: 0;
      border-top: 0;
    }

    .content-section + .content-section::before {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      left: -12px;
      width: 1px;
      background: var(--border);
    }

    .content-section-heading {
      min-height: 42px;
    }

    .card-list {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 24px;
      align-content: start;
      align-items: stretch;
    }

    /* Error and quick-add rows are siblings, so only-of-type keeps a lone
       visible section full width without changing the section data flow. */
    .card-list > .content-section:only-of-type {
      grid-column: 1 / -1;
    }

    .card-list > .empty-state,
    .card-list > .quick-add-card {
      grid-column: 1 / -1;
    }



    .page-title {
      font-size: clamp(30px, 4vw, 38px);
    }
  }

  @media (min-width: 768px) and (orientation: landscape) {
    .page-chrome {
      padding: calc(8px + env(safe-area-inset-top, 0px)) 0 4px;
    }

    .page-title {
      font-size: 24px;
    }

  }

  /* Viola follows the prototype's compact photo, paper panel, and open rhythm. */
  .departures-view.viola {
    height: auto;
    min-height: 100%;
    padding-inline: var(--page-gutter);
    font-family: 'Viola', sans-serif;

    .content-section-heading h2 { font-size: 18px; font-weight: 600; letter-spacing: -.02em; line-height: 1.3; }

    .page-chrome {
      position: relative;
      flex: 0 0 auto;
      align-items: flex-end;
      min-height: calc(235px + env(safe-area-inset-top, 0px));
      margin: 0 calc(-1 * var(--page-gutter));
      padding: calc(80px + env(safe-area-inset-top, 0px)) 23px 30px;
      background: #4c231a var(--station-photo) center 42% / cover;
      color: #fff4e7;
      isolation: isolate;
    }
    .page-chrome::before {
      position: absolute;
      z-index: -1;
      inset: 0;
      content: '';
      background: linear-gradient(180deg, #291509a6, #391c1166 40%, #421c1aa6);
    }
    .hero-brand {
      position: absolute;
      top: calc(19px + env(safe-area-inset-top, 0px));
      left: 23px;
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 25px;
      font-weight: 700;
      letter-spacing: -.04em;
    }
    .hero-brand svg { width: 24px; height: 24px; }
    .hero-copy { width: 100%; min-width: 0; }
    .page-title {
      color: #fff4e7;
      font-family: inherit;
      font-size: 31px;
      font-weight: 500;
      letter-spacing: -.035em;
      line-height: 1.02;
    }
    .page-title span { color: #ffc391; }
    .hero-copy > p { margin-top: 8px; color: #fff2df; font-size: 12px; }
    .hero-page-tabs { display: flex; gap: 6px; margin-top: 16px; overflow-x: auto; scrollbar-width: none; }
    .hero-page-tabs button {
      flex: 0 0 auto;
      min-height: 38px;
      max-width: 180px;
      overflow: hidden;
      padding: 0 15px;
      border: 0;
      border-radius: 99px;
      background: #311c1373;
      color: #fff4e7;
      font: inherit;
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
      cursor: pointer;
    }
    .hero-page-tabs button.current { background: #fff6ea; color: #38291f; }
    .hero-add-page { width: 38px; padding: 0 !important; }
    .hero-add-page svg { width: 16px; height: 16px; }
    .header-actions { position: absolute; top: calc(13px + env(safe-area-inset-top, 0px)); right: 18px; gap: 4px; }
    .header-icon-btn { width: 44px; height: 44px; margin: 0; border-radius: 50%; background: #fff2dd26; color: #fff4e7; }
    .sl-ticket-btn .sl-logo { filter: grayscale(1) brightness(0) invert(1); }
    .hero-tools { position: relative; }
    .hero-tools > summary { display: grid; place-items: center; width: 44px; height: 44px; list-style: none; border-radius: 50%; background: #fff2dd26; cursor: pointer; }
    .hero-tools > summary::-webkit-details-marker { display: none; }
    .hero-tools > summary svg { width: 22px; height: 22px; }
    .hero-tools-menu { position: absolute; z-index: 5; top: 50px; right: 0; display: grid; min-width: 180px; padding: 6px; border-radius: 16px; background: var(--surface-elevated); box-shadow: 0 8px 25px #00000030; }
    .hero-tools-menu button { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 10px; border: 0; border-radius: 10px; background: transparent; color: var(--text); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
    .hero-tools-menu svg { width: 20px; height: 20px; }
    .card-list { flex: 0 0 auto; overflow: visible; padding-top: 16px; padding-bottom: 24px; }
    .content-section-heading { margin-top: 8px; }
    > :global(.notice-bar) { margin-top: 12px; }
    .photo-credit { display: block; width: fit-content; margin-top: 18px; color: var(--text-muted); font-size: 9px; text-underline-offset: 3px; }
    @media (hover: hover) {
      .header-icon-btn:hover, .hero-tools > summary:hover { background: #fff2dd45; }
      .hero-tools-menu button:hover { background: var(--surface-hover); }
      .hero-page-tabs button:not(.current):hover { background: #311c13a0; }
    }
    @media (min-width: 768px) {
      .page-chrome { min-height: 270px; padding-left: 32px; background-position: center 45%; }
      .hero-brand { left: 32px; }
      .page-title { font-size: 38px; }
      .card-list { display: grid; }
    }
  }
</style>
