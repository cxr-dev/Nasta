<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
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
  let { stop, stops, query, searching, searchError, onQuery, onPick, onClear, formatDistance }: {
    stop: TransitStopSearchResult | null;
    stops: TransitStopSearchResult[];
    query: string;
    searching: boolean;
    searchError: string | null;
    onQuery: (query: string) => void;
    onPick: (stop: TransitStopSearchResult) => void;
    onClear: () => void;
    formatDistance: (stop: TransitStopSearchResult) => string;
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
  let locale = $derived(resolveLocale(getSettings().language));
  let t = $derived(translations[locale]);
  let current = $derived(stop && board?.stopId === stop.id ? board : null);
  let departures = $derived(current?.departures ?? []);
  let modeNames = $derived({ bus: t.transportBus, metro: t.transportMetro, train: t.transportTrain, tram: t.transportTram, boat: t.transportBoat });
  let lines = $derived([...new Map(departures.map((departure) => [departureFilterKey(departure), {
    key: departureFilterKey(departure),
    number: departure.line,
    type: getTransportType(departure.transportMode),
  }])).values()].sort((left, right) => left.number.localeCompare(right.number, locale, { numeric: true }) || left.type.localeCompare(right.type)));
  let activeLine = $derived(lines.some((entry) => entry.key === line) ? line : null);
  let visibleDepartures = $derived(activeLine ? departures.filter((departure) => departureFilterKey(departure) === activeLine) : departures);

  $effect(() => {
    const selected = stop;
    untrack(() => {
      line = null;
      if (scroller) scroller.scrollTop = 0;
      if (selected) {
        session.activate('board', selected);
        if (snap === 'peek') snap = 'half';
      } else {
        session.deactivate();
      }
    });
  });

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
  function updateQuery(value: string) {
    onQuery(value);
    if (snap === 'peek') changeSnap('half');
  }
</script>

<section
  class="map-drawer"
  class:dragging={drag !== null}
  data-snap={snap}
  style:--drag-height={drag ? `${drag.height + shift}px` : undefined}
  bind:this={sheet}
  aria-label={t.mapDeparturePanel}
>
  <button
    class="grip"
    type="button"
    aria-label={snap === 'full' ? t.mapCollapseDepartures : t.mapExpandDepartures}
    aria-expanded={snap !== 'peek'}
    aria-controls="nearby-map-drawer-content"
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
  ><span aria-hidden="true"></span></button>

  {#snippet stopIcon(item: TransitStopSearchResult, size: number)}
    {@const mode = primaryStopMode(item.modes)}
    {#if mode}<TransportIcon type={getTransportType(mode)} {size} ariaLabel={modeNames[getTransportType(mode)]} />{:else}<span aria-hidden="true">•</span>{/if}
  {/snippet}
  {#if stop}
    <header class="drawer-header">
      <span class="stop-symbol">{@render stopIcon(stop, 20)}</span>
      <div class="stop-heading">
        <h2>{stop.name}</h2>
        <span>{formatDistance(stop) || t.departures}</span>
      </div>
      <button type="button" class="clear-stop" aria-label={t.mapClearStop} onclick={onClear}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke-linecap="round"/></svg>
      </button>
    </header>
  {:else}
    <div class="search-wrap">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5" stroke-linecap="round"/></svg>
      <input type="search" aria-label={t.searchStops} placeholder={t.searchPlaceholder} value={query} onfocus={() => { if (snap === 'peek') changeSnap('half'); }} oninput={(event) => updateQuery(event.currentTarget.value)} autocomplete="off" enterkeyhint="search" />
    </div>
  {/if}

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users need a focusable scroll region) -->
  <div id="nearby-map-drawer-content" class="drawer-scroll" bind:this={scroller} tabindex={snap === 'peek' ? -1 : 0} inert={snap === 'peek'}>
    {#if stop}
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
      {:else}
        {#if current.error}<p class="status" role="status">{t.nearbyShowingStale}</p>{/if}
        {#if current.extendedForecast}<p class="status">{t.nearbyNextService}</p>{/if}
        <ul class="departure-rows" aria-label={t.departures}>
          {#each visibleDepartures as departure (departure.id)}
            <li class="departure-row">
              <span class="line-number">
                <TransportIcon type={getTransportType(departure.transportMode)} size={14} ariaLabel={modeNames[getTransportType(departure.transportMode)]} />{departure.line}
              </span>
              <span class="destination">{departure.destination}</span>
              <strong class:imminent={departure.minutes <= 3}>{countdown(departure)}</strong>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <h2 class="list-label">{query.trim().length >= 2 ? t.searchStops : t.nearestStops}</h2>
      {#if searching}<p class="status" role="status">{t.loading}…</p>
      {:else if searchError}<p class="status" role="status">{searchError}</p>
      {:else if stops.length === 0}<p class="status" role="status">{query.trim().length >= 2 ? t.noStops : t.noNearbyStops}</p>
      {:else}
        <ul class="stop-rows">
          {#each stops as item (item.id)}
            <li><button type="button" onclick={() => onPick(item)}>
              <span class="stop-symbol">{@render stopIcon(item, 17)}</span>
              <span>{item.name}</span><small>{formatDistance(item)}</small>
            </button></li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
</section>

<style>
  .map-drawer {
    --sheet-peek: calc(101px + env(safe-area-inset-bottom, 0px));
    --sheet-half: max(var(--sheet-peek), min(46dvh, 470px));
    --sheet-full: calc(100dvh - max(86px, calc(env(safe-area-inset-top, 0px) + 76px)));
    position: absolute; z-index: 4; bottom: 0; left: 50%; translate: -50% 0;
    width: min(100% - 16px, 600px); height: clamp(var(--sheet-peek), var(--drag-height, var(--snap-height)), max(var(--sheet-half), var(--sheet-full)));
    display: flex; flex-direction: column; min-height: 0; box-sizing: border-box;
    background: var(--surface); color: var(--text); border: 1px solid var(--border); border-bottom: 0; border-radius: 24px 24px 0 0;
    box-shadow: 0 -7px 28px var(--shadow-tint); padding: 0 14px env(safe-area-inset-bottom, 0px); transition: height 180ms ease-out;
  }
  .map-drawer[data-snap="peek"] { --snap-height: var(--sheet-peek); }
  .map-drawer[data-snap="half"] { --snap-height: var(--sheet-half); }
  .map-drawer[data-snap="full"] { --snap-height: var(--sheet-full); }
  .map-drawer.dragging { transition: none; }
  .grip { display: grid; place-items: center; flex: 0 0 44px; appearance: none; border: 0; background: transparent; cursor: ns-resize; touch-action: none; user-select: none; }
  .grip span { width: 38px; height: 4px; background: var(--text-muted); border-radius: 999px; opacity: .7; }
  .drawer-header { display: flex; gap: 10px; align-items: center; padding: 1px 0 10px; }
  .stop-heading { flex: 1; min-width: 0; }
  .stop-heading h2 { margin: 0; font-size: clamp(17px, 5vw, 22px); line-height: 1.15; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .stop-heading span, .status, .stop-rows small { color: var(--text-secondary); font-size: 13px; }
  .stop-symbol { display: grid; place-items: center; flex: 0 0 34px; width: 34px; height: 34px; border-radius: 10px; background: var(--accent-subtle); color: var(--accent); }
  .clear-stop { display: grid; place-items: center; flex: 0 0 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid var(--border); background: var(--surface-emphasis); color: var(--text); cursor: pointer; }
  .clear-stop svg, .search-wrap svg { width: 20px; height: 20px; }
  .search-wrap { display: flex; flex: 0 0 46px; gap: 10px; align-items: center; padding-inline: 12px; border: 1px solid var(--border); border-radius: 13px; background: var(--surface-emphasis); color: var(--text-secondary); }
  .search-wrap svg { flex: 0 0 20px; }
  .search-wrap input { width: 100%; min-width: 0; height: 100%; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 16px; }
  .drawer-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: thin; }
  .drawer-scroll[inert] { visibility: hidden; }
  .line-filters { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 8px; }
  .line-filters button { display: inline-flex; gap: 6px; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0 12px; border: 1px solid var(--border); border-radius: 11px; background: var(--surface-emphasis); color: var(--text); font: inherit; font-weight: 700; cursor: pointer; }
  .line-filters button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent); color: var(--text-on-accent); }
  .departure-rows, .stop-rows { margin: 0; padding: 0; list-style: none; }
  .departure-row { display: grid; grid-template-columns: 55px minmax(0, 1fr) auto; gap: 10px; align-items: center; min-height: 50px; border-top: 1px solid var(--border); font-size: 14px; }
  .line-number { display: flex; gap: 4px; align-items: center; justify-content: center; min-height: 26px; border-radius: 7px; background: var(--accent-subtle); color: var(--accent); font-weight: 750; }
  .departure-row strong { text-align: right; white-space: nowrap; font-size: 15px; font-variant-numeric: tabular-nums; }
  .imminent { color: var(--accent); }
  .destination { min-width: 0; overflow-wrap: anywhere; }
  .list-label { margin: 12px 0 2px; font-size: 13px; color: var(--text-secondary); font-weight: 650; }
  .stop-rows button { display: grid; width: 100%; min-height: 50px; grid-template-columns: 34px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 4px 0; border: 0; border-top: 1px solid var(--border); background: transparent; color: var(--text); text-align: left; font: inherit; cursor: pointer; }
  button:focus-visible, input:focus-visible, .drawer-scroll:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -2px; }
  .status button { min-height: 44px; color: var(--accent); background: none; border: 0; text-decoration: underline; font: inherit; }
  @media (prefers-reduced-motion: reduce) { .map-drawer { transition: none; } }
</style>
