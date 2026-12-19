<script lang="ts">
  import { departureTrigger, type DepartureTrigger } from "../types/departureDetail";
  import { flushSync, onDestroy, onMount, tick, untrack } from 'svelte';
  import type { TransportType } from '../types/page';
  import { readMapStopHistory, recordMapStop, saveMapStopHistory, toggleMapFavorite } from '../services/mapStopHistory';
  import type { TransitDeparture, TransitStopSearchResult } from '../providers/types';
  import { transitService } from '../providers/init';
  import { getSettings } from '../stores/settingsStore.svelte';
  import { resolveLocale } from '../stores/localeStore.svelte';
  import { translations } from '../lib/i18n';
  import { createNearbySession, type NearbySessionSnapshot } from '../services/nearbySession';
  import { departureFilterKey, primaryStopMode } from '../lib/nearbyTransport';
  import { getTransportType } from '../lib/getTransportType';
  import TransportIcon from './TransportIcon.svelte';

  type Snap = 'peek' | 'half' | 'full';
  let { stop, stops, query, searching, searchError, onQuery, onPick, onOpenDeparture, onExploreStop, onClear, formatDistance, mapPage = false, active = true, nearestStop = null, nearestPreview = [] }: {
    stop: TransitStopSearchResult | null;
    stops: TransitStopSearchResult[];
    query: string;
    searching: boolean;
    searchError: string | null;
    onQuery: (query: string) => void;
    onPick: (stop: TransitStopSearchResult) => void;
    onExploreStop?: (stop: TransitStopSearchResult, trigger: HTMLElement) => void;
    onOpenDeparture?: (stop: TransitStopSearchResult, departure: TransitDeparture, trigger: DepartureTrigger) => void;
    onClear: () => void;
    formatDistance: (stop: TransitStopSearchResult) => string;
    mapPage?: boolean;
    active?: boolean;
    nearestStop?: TransitStopSearchResult | null;
    nearestPreview?: TransitDeparture[];
  } = $props();

  const session = createNearbySession({ transit: transitService, clock: {
    now: () => performance.now(), setTimeout: (callback, delay) => window.setTimeout(callback, delay),
    clearTimeout: (handle) => window.clearTimeout(handle), setInterval: (callback, delay) => window.setInterval(callback, delay),
    clearInterval: (handle) => window.clearInterval(handle),
  } });
  let board = $state<NearbySessionSnapshot['board'] | null>(null);
  const unsubscribe = session.subscribe((snapshot) => { board = snapshot.board; });
  onDestroy(() => { unsubscribe(); session.destroy(); });

  const snaps: Snap[] = ['peek', 'half', 'full'];
  let snap = $state<Snap>('peek');
  let shift = $state(0);
  let drag = $state<{ pointer: number; y: number; height: number } | null>(null);
  let skipClick = false;
  let sheet: HTMLElement;
  let scroller: HTMLElement;
  let line = $state<string | null>(null);
  let mode = $state<TransportType | null>(null);
  let searchOpen = $state(false);
  let beforeSearch: Snap = 'peek';
  let searchInput: HTMLInputElement | undefined = $state();
  let searchButton: HTMLButtonElement | undefined = $state();
  let stopHeading: HTMLHeadingElement | undefined = $state();
  let keyboardInset = $state(0);
  let stopHistory = $state(readMapStopHistory());
  let enteredStopId: string | null = null;
  let activeBoardId: string | null = null;

  onMount(() => {
    const viewport = window.visualViewport;
    function resize() {
      keyboardInset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    }
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    resize();
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
    };
  });
  let locale = $derived(resolveLocale(getSettings().language));
  let t = $derived(translations[locale]);
  let current = $derived(stop && board?.stopId === stop.id ? board : null);
  let departures = $derived(current?.departures ?? []);
  let modeNames = $derived({ bus: t.transportBus, metro: t.transportMetro, train: t.transportTrain, tram: t.transportTram, boat: t.transportBoat });
  const modeOrder: TransportType[] = ['metro', 'train', 'tram', 'bus', 'boat'];
  let availableModes = $derived(modeOrder.filter(type => stop?.modes.some(item => getTransportType(item) === type)
    || departures.some(item => getTransportType(item.transportMode) === type)));
  let activeMode = $derived(mode && availableModes.includes(mode) ? mode : null);
  let modeDepartures = $derived(activeMode ? departures.filter(item => getTransportType(item.transportMode) === activeMode) : departures);
  let lines = $derived([...new Map(modeDepartures.map((departure) => [departureFilterKey(departure), {
    key: departureFilterKey(departure),
    number: departure.line,
    type: getTransportType(departure.transportMode),
  }])).values()].sort((left, right) => left.number.localeCompare(right.number, locale, { numeric: true }) || left.type.localeCompare(right.type)));
  let activeLine = $derived(lines.some((entry) => entry.key === line) ? line : null);
  let visibleDepartures = $derived(activeLine ? modeDepartures.filter((departure) => departureFilterKey(departure) === activeLine) : modeDepartures);
  let recent = $derived(stopHistory.recent.filter(item => !stopHistory.favorites.some(favorite => favorite.id === item.id)));
  let showingSearch = $derived(searchOpen || !stop);
  let peekStop = $derived(!searchOpen && mapPage && snap === 'peek'
    ? stop && visibleDepartures[0] ? stop : !stop && nearestPreview[0] ? nearestStop : null
    : null);
  let peekDeparture = $derived(stop ? visibleDepartures[0] : nearestPreview[0]);
  const contentId = $props.id();

  // Switch boards only when the identity changes. Leaving the tab pauses
  // polling without dropping the selected stop, filter or drawer position.
  $effect(() => {
    const selected = stop;
    const enabled = active;
    untrack(() => {
      const selection = selected?.id ?? null;
      if (selection !== enteredStopId) {
        enteredStopId = selection;
        line = null;
        mode = null;
        if (scroller) scroller.scrollTop = 0;
        if (selected) {
          stopHistory = { ...stopHistory, recent: recordMapStop(stopHistory.recent, selected) };
          saveMapStopHistory(stopHistory);
          if (!searchOpen && snap === 'peek') snap = 'half';
        }
      }
      const nextBoard = enabled ? selection : null;
      if (nextBoard !== activeBoardId) {
        activeBoardId = nextBoard;
        if (selected && enabled) session.activate('board', selected);
        else session.deactivate();
      }
      if (!enabled && searchOpen) closeSearch(false);
    });
  });

  function selectFavorite(item: TransitStopSearchResult) {
    stopHistory = { ...stopHistory, favorites: toggleMapFavorite(stopHistory.favorites, item) };
    saveMapStopHistory(stopHistory);
  }
  function isFavorite(item: TransitStopSearchResult) {
    return stopHistory.favorites.some(favorite => favorite.id === item.id);
  }
  function clearHistory() {
    stopHistory = { ...stopHistory, recent: [] };
    saveMapStopHistory(stopHistory);
  }
  function beginSearch(focus = false) {
    if (!searchOpen) {
      beforeSearch = snap;
      flushSync(() => { searchOpen = true; });
      if (scroller) scroller.scrollTop = 0;
    }
    if (focus) searchInput?.focus({ preventScroll: true });
  }
  function closeSearch(restoreFocus = true) {
    searchInput?.blur();
    searchOpen = false;
    onQuery('');
    changeSnap(beforeSearch);
    if (restoreFocus && stop) requestAnimationFrame(() => searchButton?.focus({ preventScroll: true }));
  }
  function pick(item: TransitStopSearchResult) {
    const next = (searchOpen ? beforeSearch : snap) === 'full' ? 'full' : 'half';
    if (searchOpen) {
      searchInput?.blur();
      searchOpen = false;
      onQuery('');
    }
    onPick(item);
    changeSnap(next);
    void tick().then(() => stopHeading?.focus({ preventScroll: true }));
  }
  function clearSelection() {
    onClear();
    changeSnap('peek');
    // Keep keyboard focus usable without opening the mobile keyboard.
    void tick().then(() => sheet.querySelector<HTMLButtonElement>('.grip')?.focus({ preventScroll: true }));
  }
  function resetResults(event: Event) {
    onQuery((event.currentTarget as HTMLInputElement).value);
    if (scroller) scroller.scrollTop = 0;
  }
  function searchKeys(event: KeyboardEvent) {
    if (event.key === 'Escape' && searchOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    } else if (event.key === 'Enter' && query.trim().length >= 2 && !searching && stops[0] && !searchError) {
      event.preventDefault();
      pick(stops[0]);
    }
  }

  function changeSnap(next: Snap) {
    snap = next;
    if (next === 'peek' && scroller) scroller.scrollTop = 0;
  }
  function step(delta: number) { changeSnap(snaps[Math.max(0, Math.min(2, snaps.indexOf(snap) + delta))]); }
  function pointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    skipClick = false;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, y: event.clientY, height: sheet.clientHeight };
  }
  function pointerMove(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    shift = drag.y - event.clientY;
  }
  function pointerEnd(event: PointerEvent, cancelled = false) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const distance = drag.y - event.clientY;
    skipClick = !cancelled && Math.abs(distance) > 8;
    if (!cancelled && Math.abs(distance) > 38) step(distance > 0 ? 1 : -1);
    drag = null;
    shift = 0;
  }
  function toggle(event: MouseEvent) {
    if (event.detail > 0 && skipClick) { skipClick = false; return; }
    changeSnap(snap === 'full' ? 'peek' : snaps[snaps.indexOf(snap) + 1]);
  }
  function countdown(item: TransitDeparture) {
    if (item.minutes <= 0) return t.departureNow;
    if (item.minutes < 60) return `${item.minutes} ${t.minutesShort}`;
    return item.expectedTime == null ? item.scheduledTime : new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
      timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(item.expectedTime);
  }
</script>

<section
  class="map-drawer"
  class:dragging={drag !== null}
  class:map-page={mapPage}
  class:searching={searchOpen}
  class:show-peek={Boolean(peekStop && peekDeparture)}
  data-snap={snap}
  style:--keyboard-inset={searchOpen ? `${keyboardInset}px` : undefined}
  style:--drag-height={drag ? `${drag.height + shift}px` : undefined}
  bind:this={sheet}
  aria-label={t.mapDeparturePanel}
>
  {#if !searchOpen}<button
    class="grip"
    type="button"
    aria-label={snap === 'full' ? t.mapCollapseDepartures : t.mapExpandDepartures}
    aria-expanded={snap !== 'peek'}
    aria-controls={contentId}
    onpointerdown={pointerDown}
    onpointermove={pointerMove}
    onpointerup={pointerEnd}
    onpointercancel={(event) => pointerEnd(event, true)}
    onlostpointercapture={(event) => pointerEnd(event, true)}
    onclick={toggle}
    onkeydown={(event) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        step(event.key === 'ArrowUp' ? 1 : -1);
      }
    }}
  ><span aria-hidden="true"></span></button>{/if}

  {#snippet stopIcon(item: TransitStopSearchResult, size: number)}
    {@const mode = primaryStopMode(item.modes)}
    {#if mode}<TransportIcon type={getTransportType(mode)} {size} ariaLabel={modeNames[getTransportType(mode)]} />{:else}<span aria-hidden="true">•</span>{/if}
  {/snippet}
  {#snippet searchIcon()}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5" stroke-linecap="round"/></svg>
  {/snippet}
  {#snippet crossIcon()}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke-linecap="round"/></svg>
  {/snippet}
  {#snippet star(item: TransitStopSearchResult)}
    <button type="button" class="drawer-action favorite-action" aria-pressed={isFavorite(item)} aria-label={(isFavorite(item) ? t.mapRemoveFavorite : t.mapAddFavorite).replace('{stop}', item.name)} onclick={() => selectFavorite(item)}>
      <svg viewBox="0 0 24 24" fill={isFavorite(item) ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z"/></svg>
    </button>
  {/snippet}
  {#snippet stopList(items: TransitStopSearchResult[])}
    <ul class="stop-rows">
      {#each items as item (item.id)}
        <li>
          <button type="button" class="stop-choice" onclick={() => pick(item)}>
            <span class="stop-symbol">{@render stopIcon(item, 17)}</span>
            <span class="stop-copy"><strong>{item.name}</strong>{#if item.locality}<small>{item.locality}</small>{/if}</span>
            {#if formatDistance(item)}<small>{formatDistance(item)}</small>{/if}
          </button>
          {#if searchOpen}{@render star(item)}{/if}
        </li>
      {/each}
    </ul>
  {/snippet}
  {#if stop && !showingSearch}
    <header class="drawer-header">
      <div class="stop-heading">
        <h2 tabindex="-1" bind:this={stopHeading}>{stop.name}</h2>
        {#if stop.coord && onExploreStop}
          <button type="button" class="explore-stop" onclick={(event) => { if (stop) onExploreStop?.(stop, event.currentTarget); }}>{t.exploreNearStop.replace('{stop}', stop.name)}</button>
        {:else}
          <span>{formatDistance(stop) || t.departures}</span>
        {/if}
      </div>
      <button type="button" class="drawer-action" bind:this={searchButton} aria-label={t.mapStopSearch} onclick={() => beginSearch(true)}>{@render searchIcon()}</button>
      {@render star(stop)}
      <button type="button" class="drawer-action" aria-label={t.mapDeselectStop} onclick={clearSelection}>{@render crossIcon()}</button>
    </header>
  {:else}
    <div class="search-bar">
      <label class="search-wrap">
        {@render searchIcon()}
        <input bind:this={searchInput} type="search" aria-label={t.searchStops} placeholder={t.mapStopSearch} value={query} onfocus={() => beginSearch()} oninput={resetResults} onkeydown={searchKeys} autocomplete="off" enterkeyhint="search" />
      </label>
      {#if searchOpen}<button type="button" class="drawer-action" aria-label={t.mapCloseSearch} onclick={() => closeSearch()}>{@render crossIcon()}</button>{/if}
    </div>
  {/if}

  {#if peekStop && peekDeparture}
    <button type="button" class="peek-preview" onclick={() => pick(peekStop!)}>
      <span class="peek-copy"><strong>{stop ? peekDeparture.destination : peekStop.name}</strong><small>{peekDeparture.line} · {stop ? t.nextDeparture : peekDeparture.destination}</small></span>
      <strong class="peek-time">{countdown(peekDeparture)}</strong>
    </button>
  {/if}

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users need a focusable scroll region) -->
  <div id={contentId} class="drawer-scroll" bind:this={scroller} tabindex={snap === 'peek' && !searchOpen ? -1 : 0} inert={snap === 'peek' && !searchOpen}>
    {#if stop && !searchOpen}
      {#if availableModes.length > 1}
        <div class="line-filters mode-filters" role="group" aria-label={t.mapFilterModes}>
          <button type="button" aria-pressed={!activeMode} onclick={() => { mode = null; line = null; }}>{t.mapAllModes}</button>
          {#each availableModes as type (type)}
            <button type="button" aria-pressed={activeMode === type} onclick={() => { mode = activeMode === type ? null : type; line = null; }}>
              <TransportIcon {type} size={16} /><span>{modeNames[type]}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if lines.length > 1}
        <div class="line-filters" role="group" aria-label={t.mapFilterLines}>
          <button type="button" aria-pressed={!activeLine} onclick={() => { line = null; }}>{t.mapAllLines}</button>
          {#each lines as option (option.key)}
            <button type="button" data-mode={option.type} aria-label={t.mapLine + ' ' + option.number + ' · ' + modeNames[option.type]} aria-pressed={activeLine === option.key} onclick={() => { line = activeLine === option.key ? null : option.key; }}>
              <TransportIcon type={option.type} size={16} /><span>{option.number}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if !current || current.loading}
        <p class="status" role="status">{t.loading}…</p>
      {:else if current.error && departures.length === 0}
        <p class="status" role="status">{t.departuresUnavailable} <button type="button" onclick={() => void session.refresh()}>{t.retry}</button></p>
      {:else if departures.length === 0}
        <p class="status" role="status">{current.emptyState === 'invalid' ? t.nearbyInvalidData : t.nearbyNoDepartures}</p>
      {:else if visibleDepartures.length === 0}
        <p class="status" role="status">{t.mapNoModeDepartures}</p>
      {:else}
        {#if current.error}<p class="status" role="status">{t.nearbyShowingStale}</p>{/if}
        {#if current.extendedForecast}<p class="status">{t.nearbyNextService}</p>{/if}
        <ul class="departure-rows" aria-label={t.departures}>
          {#each visibleDepartures as departure (departure.id)}
            <li>
              <button type="button" class="departure-row" disabled={!onOpenDeparture} aria-label={`${t.tripShowRoute}: ${departure.line} ${departure.destination} · ${countdown(departure)}`} onclick={(event) => { if (stop) onOpenDeparture?.(stop, departure, departureTrigger(event)); }}>
              <span class="line-number">
                <TransportIcon type={getTransportType(departure.transportMode)} size={14} ariaLabel={modeNames[getTransportType(departure.transportMode)]} />{departure.line}
              </span>
              <span class="destination">{departure.destination}</span>
              <strong class:imminent={departure.minutes <= 3}>{countdown(departure)}</strong>
              <span class="route-chevron" aria-hidden="true">›</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      {#if query.trim().length >= 2}
        <h2 class="list-label">{t.searchStops}</h2>
        {#if searching}<p class="status" role="status">{t.loading}…</p>
        {:else if searchError}<p class="status" role="status">{searchError}</p>
        {:else if !stops.length}<p class="status" role="status">{t.noStops}</p>
        {:else}{@render stopList(stops)}{/if}
      {:else}
        {#if searchOpen && stopHistory.favorites.length}
          <h2 class="list-label">{t.mapFavorites}</h2>
          {@render stopList(stopHistory.favorites)}
        {/if}
        {#if searchOpen && recent.length}
          <div class="list-section-heading"><h2 class="list-label">{t.mapRecentStops}</h2><button type="button" onclick={clearHistory}>{t.mapClearHistory}</button></div>
          {@render stopList(recent)}
        {/if}
        {#if stops.length}
          <h2 class="list-label">{t.nearestStops}</h2>
          {@render stopList(stops)}
        {:else if !searchOpen}
          <p class="status" role="status">{searching ? t.loading : t.noNearbyStops}</p>
        {:else if stopHistory.favorites.length === 0 && recent.length === 0}
          <p class="status">{t.mapSearchHint}</p>
        {/if}
      {/if}
    {/if}
  </div>
</section>

<style>
  .explore-stop { display: block; min-height: 44px; padding: 1px 3px 1px 0; border: 0; background: none; color: var(--accent); font-size: 13px; font-weight: 650; text-align: left; cursor: pointer; }

  .map-drawer {
    --dock-inset: 0px;
    --actual-inset: max(var(--dock-inset), var(--keyboard-inset, 0px));
    --sheet-bottom-padding: env(safe-area-inset-bottom, 0px);
    --sheet-peek: calc(101px + var(--sheet-bottom-padding));
    --top-inset: max(86px, calc(env(safe-area-inset-top, 0px) + 76px));
    --sheet-half: max(var(--sheet-peek), min(46dvh, 470px));
    --sheet-full: calc(100dvh - var(--top-inset) - var(--actual-inset));
    position: absolute; z-index: 4; bottom: var(--actual-inset); left: 50%; translate: -50% 0;
    width: min(100% - 16px, 600px); height: clamp(var(--sheet-peek), var(--drag-height, var(--snap-height)), max(var(--sheet-half), var(--sheet-full)));
    display: flex; flex-direction: column; min-height: 0; box-sizing: border-box;
    background: var(--surface); color: var(--text); border: 1px solid var(--border); border-bottom: 0; border-radius: 24px 24px 0 0;
    box-shadow: 0 -7px 28px var(--shadow-tint); padding: 0 14px var(--sheet-bottom-padding); transition: height 180ms ease-out;
  }
  .map-drawer[data-snap="peek"] { --snap-height: var(--sheet-peek); }
  .map-drawer[data-snap="half"] { --snap-height: var(--sheet-half); }
  .map-drawer[data-snap="full"] { --snap-height: var(--sheet-full); }
  .map-drawer.map-page {
    --dock-inset: var(--dock-content-inset);
    --sheet-bottom-padding: 7px;
    border-bottom: 1px solid var(--border);
    border-radius: 24px;
  }
  .map-drawer.show-peek { --sheet-peek: calc(155px + var(--sheet-bottom-padding)); }
  .map-drawer.searching {
    --sheet-search-top: max(28px, calc(env(safe-area-inset-top, 0px) + 8px));
    height: calc(100dvh - var(--sheet-search-top) - var(--actual-inset));
    max-height: calc(100dvh - var(--sheet-search-top) - var(--actual-inset));
    padding-top: 12px;
    transition: none;
  }
  .map-drawer.dragging { transition: none; }
  .grip { display: grid; place-items: center; flex: 0 0 44px; appearance: none; border: 0; background: transparent; cursor: ns-resize; touch-action: none; user-select: none; }
  .grip span { width: 38px; height: 4px; background: var(--text-muted); border-radius: 999px; opacity: .7; }
  .drawer-header { display: flex; gap: 10px; align-items: center; padding: 1px 0 10px; }
  .stop-heading { flex: 1; min-width: 0; }
  .stop-heading h2 { margin: 0; font-size: clamp(17px, 5vw, 22px); line-height: 1.15; overflow-wrap: anywhere; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .stop-heading span, .status, .stop-rows small { color: var(--text-secondary); font-size: 13px; }
  .stop-symbol { display: grid; place-items: center; flex: 0 0 34px; width: 34px; height: 34px; border-radius: 10px; background: var(--accent-subtle); color: var(--accent); }
  .drawer-action { display: grid; place-items: center; flex: 0 0 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid var(--border); background: var(--surface-emphasis); color: var(--text); cursor: pointer; }
  .drawer-action svg, .search-wrap svg { width: 20px; height: 20px; }
  .search-bar { display: flex; align-items: center; gap: 8px; flex: 0 0 46px; }
  .search-wrap { display: flex; flex: 1; height: 46px; min-width: 0; box-sizing: border-box; gap: 10px; align-items: center; padding-inline: 12px; border: 1px solid var(--border); border-radius: 13px; background: var(--surface-emphasis); color: var(--text-secondary); }
  .search-wrap svg { flex: 0 0 20px; }
  .search-wrap input { width: 100%; min-width: 0; height: 100%; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 16px; }
  .drawer-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: thin; }
  .drawer-scroll[inert] { visibility: hidden; }
  .line-filters { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 8px; }
  .drawer-action[aria-pressed="true"] { color: var(--accent); }
  .mode-filters { padding-top: 4px; }
  .map-drawer button { -webkit-tap-highlight-color: transparent; }
  .line-filters button { display: inline-flex; gap: 6px; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0 12px; border: 1px solid var(--border); border-radius: 11px; background: var(--surface-emphasis); color: var(--text); font: inherit; font-weight: 700; cursor: pointer; }
  .line-filters button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent); color: var(--text-on-accent); }
  .departure-rows, .stop-rows { margin: 0; padding: 0; list-style: none; }
  .departure-row { display: grid; grid-template-columns: 55px minmax(0, 1fr) auto 12px; gap: 8px; align-items: center; width: 100%; padding: 0 2px 0 0; min-height: 50px; border: 0; border-top: 1px solid var(--border); background: none; color: var(--text); text-align: left; font-size: 14px; cursor: pointer; }
  .departure-row:disabled { opacity: 1; cursor: default; }
  .route-chevron { justify-self: end; color: var(--text-muted); font-size: 20px; }
  .line-number { display: flex; gap: 4px; align-items: center; justify-content: center; min-height: 26px; border-radius: 7px; background: var(--accent-subtle); color: var(--accent); font-weight: 750; }
  .departure-row strong { text-align: right; white-space: nowrap; font-size: 15px; font-variant-numeric: tabular-nums; }
  .imminent { color: var(--accent); }
  .destination { min-width: 0; overflow-wrap: anywhere; }
  .list-label { margin: 12px 0 2px; font-size: 13px; color: var(--text-secondary); font-weight: 650; }
  .stop-rows li { display: flex; align-items: center; gap: 6px; border-top: 1px solid var(--border); }
  .stop-choice { display: grid; width: 100%; min-height: 50px; grid-template-columns: 34px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 4px 0; min-width: 0; border: 0; background: transparent; color: var(--text); text-align: left; font: inherit; cursor: pointer; }
  .stop-copy { display: grid; min-width: 0; }
  .stop-copy strong { min-width: 0; overflow-wrap: anywhere; font-weight: 650; }
  .stop-rows .drawer-action { border-color: transparent; background: transparent; }
  .list-section-heading { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .list-section-heading button { min-height: 44px; padding: 0 6px; border: 0; background: transparent; color: var(--text); text-decoration: underline; font: inherit; font-size: 13px; cursor: pointer; }
  .peek-preview { display: flex; gap: 10px; align-items: center; justify-content: space-between; min-height: 49px; width: 100%; padding: 4px 5px 0; border: 0; background: transparent; color: var(--text); text-align: left; font: inherit; cursor: pointer; }
  .peek-copy { display: grid; min-width: 0; }
  .peek-copy strong, .peek-copy small { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .peek-copy small { color: var(--text-secondary); font-size: 12px; }
  .peek-time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .search-wrap:focus-within { outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -2px; }
  .search-wrap input:focus-visible { outline: none; }
  button:focus-visible, .drawer-scroll:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -2px; }
  .status button { min-height: 44px; color: var(--accent); background: none; border: 0; text-decoration: underline; font: inherit; }
  @media (prefers-reduced-motion: reduce) { .map-drawer { transition: none; } }
</style>
