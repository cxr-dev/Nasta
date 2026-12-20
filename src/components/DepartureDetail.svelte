<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { createHistoryView } from '../lib/historyView';
  import { getT } from '../stores/localeStore.svelte';
  import { resolveDepartureRoute } from '../services/departureRoute';
  import type { DepartureDetail, DepartureTrigger } from '../types/departureDetail';
  import type { TransitStopSearchResult } from '../providers/types';
  import NearbyMap from './NearbyMap.svelte';
  import TransportIcon from './TransportIcon.svelte';
  import SurfaceControl from './SurfaceControl.svelte';

  let { detail, trigger, onClose }: { detail: DepartureDetail; trigger: DepartureTrigger; onClose: () => void } = $props();
  const t = $derived(getT());
  const noLocation = { position: null, accuracy: null, isLoading: false, access: 'unknown' } as const;
  const panelId = $props.id();
  let dialog: HTMLDialogElement;
  let initialFocus: HTMLElement;
  let historyView: ReturnType<typeof createHistoryView> | undefined;
  let result = $state<Awaited<ReturnType<typeof resolveDepartureRoute>> | null>(null);
  let expanded = $state(false);
  let drawerHandle: HTMLButtonElement;
  let selected = $state(0);
  let mapReady = $state(false);
  let mapFailed = $state(false);
  let mapAttempt = $state(0);
  let loadAttempt = $state(0);
  let resetViewToken = $state(0);
  let focusStop = $state<{ coord: [number, number]; revealOnly: boolean } | null>(null);
  let dragStart: number | null = null;
  let dragHandled = false;
  let initialFit = false;

  const points = $derived(result?.points ?? []);
  const mapStops = $derived<TransitStopSearchResult[]>(points.map((stop, index) => ({
    ...stop, coord: stop.coord ?? undefined, id: String(index), modes: [detail.transportType], relevance: 1, locationType: 'stop',
  })));
  const center = $derived(detail.origin.coord ?? points[0]?.coord ?? ([59.33, 18.06] as [number, number]));
  const hasMapOverview = $derived((result?.geometry.length ?? 0) >= 2 || points.filter(point => point.coord).length >= 2);
  const title = $derived(`${detail.line} ${t.violaTowards.toLocaleLowerCase()} ${detail.destination}`);

  onMount(() => {
    historyView = createHistoryView('departure-detail', {
      onEnter: () => {},
      onExit: () => {
        dialog.close();
        onClose();
        void tick().then(restoreDepartureFocus);
      },
    });
    dialog.showModal();
    if (trigger.pointer) initialFocus.focus({ preventScroll: true });
    historyView.enter();
    return () => { dialog.close(); historyView?.destroy(); };
  });

  function restoreDepartureFocus() {
    const { element, pointer } = trigger;
    if (!element.isConnected || element.disabled) return;
    if (pointer && (element !== document.activeElement || element.matches(':focus-visible'))) {
      element.setAttribute('data-trip-pointer-focus', '');
      const clearMarker = () => {
        element.removeAttribute('data-trip-pointer-focus');
        element.removeEventListener('keydown', clearMarker);
        element.removeEventListener('blur', clearMarker);
      };
      element.addEventListener('keydown', clearMarker);
      element.addEventListener('blur', clearMarker);
    }
    element.focus({ preventScroll: true });
    if (element !== document.activeElement) element.removeAttribute('data-trip-pointer-focus');
  }

  $effect(() => {
    loadAttempt;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort('timeout'), 9000);
    controller.signal.addEventListener('abort', () => {
      if (controller.signal.reason === 'timeout') result = { points: [], geometry: [], kind: 'unavailable' };
    });
    result = null;
    initialFit = false;
    void resolveDepartureRoute(detail.origin, detail.destination, detail.line, detail.directionCode, controller.signal)
      .then(value => { if (!controller.signal.aborted) result = value; })
      .catch(() => { if (!controller.signal.aborted) result = { points: [], geometry: [], kind: 'unavailable' }; })
      .finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  });

  $effect(() => {
    if (mapReady && hasMapOverview && !initialFit) {
      initialFit = true;
      resetViewToken += 1;
    }
  });

  function showRoute() {
    focusStop = null;
    expanded = false;
    resetViewToken += 1;
  }
  function selectStop(index: number, fromList: boolean) {
    selected = index;
    const coord = points[index]?.coord;
    if (coord && fromList && !mapFailed) {
      expanded = false;
      focusStop = { coord, revealOnly: false };
      drawerHandle.focus({ preventScroll: true });
    }
  }
  function finishDrag(event: PointerEvent) {
    if (dragStart === null) return;
    const delta = event.clientY - dragStart;
    dragStart = null;
    if (Math.abs(delta) < 28) return;
    dragHandled = true;
    expanded = delta < 0;
  }
  function close() { historyView?.back(); }
</script>

<dialog bind:this={dialog} class="trip-detail" aria-label={title} data-no-page-swipe oncancel={(event) => { event.preventDefault(); close(); }}>
  <div class="trip-map" data-testid="trip-route-map">
    {#if !mapFailed}
      {#key mapAttempt}
        <NearbyMap active center={center} location={noLocation} showLocationMarker={false} stops={mapStops}
          route={points} routeGeometry={result?.geometry ?? []} routeDetail
          routeBottomFraction={.41}
          selectedId={String(selected)} interactionMode="fullscreen" {resetViewToken} {focusStop}
          label={t.tripRouteMap} onSelectStop={(stop) => selectStop(Number(stop.id), false)}
          onReady={() => { mapReady = true; }} onFatalError={() => { mapFailed = true; mapReady = false; }} />
      {/key}
    {/if}
    <div class="map-toolbar">
      <SurfaceControl kind="back" tone="overlay" label={t.back} onclick={close} />
      {#if mapReady && hasMapOverview}
        <button type="button" class="map-button" onclick={showRoute}>{t.tripWholeRoute}</button>
      {/if}
    </div>
    {#if mapFailed}
      <div class="map-state" role="status">{t.mapUnavailable}<button type="button" onclick={() => { mapFailed = false; mapAttempt += 1; initialFit = false; }}>{t.retry}</button></div>
    {/if}
    {#if !mapFailed}
      {#if !result}
        <p class="map-note" role="status">{t.tripLoadingRoute}</p>
      {:else if result.kind === 'geometry'}
        <p class="map-note">{t.tripPlannedRoute}</p>
      {:else}
        <div class="map-state"><span role="status">{result.kind === 'stops-only' ? t.tripStopsOnly : t.tripRouteUnavailable}</span><button type="button" onclick={() => loadAttempt += 1}>{t.retry}</button></div>
      {/if}
    {/if}
  </div>

  <section class="trip-drawer" class:expanded bind:this={initialFocus} tabindex="-1" aria-label={t.tripRouteStops}>
    <button type="button" class="drawer-handle" bind:this={drawerHandle} aria-expanded={expanded} aria-controls={panelId}
      aria-label={expanded ? t.tripCollapseStops : t.tripExpandStops}
      onpointerdown={(event) => { dragStart = event.clientY; dragHandled = false; event.currentTarget.setPointerCapture(event.pointerId); }}
      onpointerup={finishDrag} onpointercancel={() => { dragStart = null; dragHandled = false; }}
      onclick={() => { if (!dragHandled) expanded = !expanded; dragHandled = false; }}
    ><span></span></button>
    <div class="ticket" data-testid="trip-ticket">
      <div class="ticket-body">
        <div class="ticket-main">
          <div class="ticket-line"><TransportIcon type={detail.transportType} size={17} /><strong>{detail.line}</strong></div>
          <div class="ticket-destination"><small>{t.violaTowards}</small><h2>{detail.destination}</h2></div>
        </div>
        <div class="ticket-time">{#if detail.countdown}<strong>{detail.countdown}</strong>{/if}<span>{detail.clock}</span></div>
      </div>
      <div class="ticket-tear"><span>{t.tripBoarding}</span><strong>{detail.origin.name}</strong></div>
    </div>
    <div id={panelId} class="drawer-content" hidden={!expanded}>
      {#if !result}
        <p role="status">{t.loading}…</p>
      {:else if points.length < 2}
        <div class="stop-status"><p role="status">{t.routeStopsUnavailable}</p><button type="button" onclick={() => loadAttempt += 1}>{t.retry}</button></div>
      {:else}
        <ol class="timeline" data-testid="trip-stop-list">
          {#each points as stop, index (index)}
            {@const label = index === 0 ? t.tripBoarding : index === points.length - 1 ? t.tripTerminus : index === 1 ? t.tripNextFromBoarding : ''}
            <li class:chosen={selected === index}>
              {#if stop.coord && !mapFailed}
                <button type="button" aria-pressed={selected === index} onclick={() => selectStop(index, true)}>
                  <span>{stop.name}</span>{#if label}<small>{label}</small>{/if}
                </button>
              {:else}
                <div><span>{stop.name}</span>{#if label}<small>{label}</small>{/if}</div>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    </div>
    {#if !expanded}
      <button type="button" class="drawer-expand" aria-controls={panelId} aria-expanded={false} onclick={() => expanded = true}>{t.tripExpandStops}<span aria-hidden="true">⌃</span></button>
    {/if}
  </section>
</dialog>

<style>
  .trip-detail { position: fixed; inset: 0; width: 100%; max-width: none; height: 100%; height: 100dvh; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; overscroll-behavior: contain; background: var(--journey-map-bg, var(--bg)); color: var(--text); }
  :global(html[data-app-display='standalone']) .trip-detail { height: auto; }
  .trip-map { position: absolute; inset: 0; isolation: isolate; }
  .trip-map :global(.maplibregl-ctrl-bottom-right) { top: calc(60px + env(safe-area-inset-top, 0px)); bottom: auto; right: 12px; }
  .map-toolbar { position: absolute; inset: calc(12px + env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) auto max(12px, env(safe-area-inset-left, 0px)); display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; pointer-events: none; }
  .map-toolbar > :global(*) { pointer-events: auto; }
  .map-button, .map-state button, .stop-status button { min-height: 44px; padding: 0 15px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface-elevated); color: var(--text); cursor: pointer; font-weight: 650; }
  .map-note, .map-state { position: absolute; left: max(12px, env(safe-area-inset-left, 0px)); top: calc(65px + env(safe-area-inset-top, 0px)); max-width: calc(100% - 85px); padding: 7px 10px; border-radius: 11px; background: var(--surface); color: var(--text-secondary); font-size: .79rem; }
  .map-state { display: grid; gap: 9px; }
  .trip-drawer { position: absolute; bottom: 0; left: 50%; width: min(100%, 560px); max-height: calc(100% - 116px - env(safe-area-inset-top, 0px)); transform: translateX(-50%); display: flex; flex-direction: column; padding: 0 12px max(8px, env(safe-area-inset-bottom, 0px)); background: var(--surface); border-radius: 24px 24px 0 0; border: 1px solid var(--border); box-shadow: 0 -12px 32px #0003; }
  .trip-drawer:focus { outline: none; }
  .trip-drawer.expanded { max-height: calc(100% - 87px - env(safe-area-inset-top, 0px)); }
  .drawer-handle { flex: 0 0 44px; width: 100%; display: grid; place-items: center; padding: 0; border: 0; background: none; cursor: grab; touch-action: none; }
  .drawer-handle span { display: block; width: 42px; height: 4px; background: var(--text-muted); opacity: .8; border-radius: 99px; }
  .ticket { --paper: var(--departure-ticket, #913716); --ink: var(--departure-ticket-text, #fff7ec); flex: 0 0 auto; border-radius: 18px; overflow: hidden; color: var(--ink); background: radial-gradient(circle at 0 calc(100% - 39px), var(--surface) 0 6px, transparent 6.5px), radial-gradient(circle at 100% calc(100% - 39px), var(--surface) 0 6px, transparent 6.5px), var(--paper); }
  .ticket-body, .ticket-main { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ticket-body { justify-content: space-between; padding: 13px 15px; }
  .ticket-line { display: grid; justify-items: center; gap: 2px; min-width: 44px; padding: 5px 7px; color: #752b16; background: #fff6ea; border-radius: 11px; }
  .ticket-destination { overflow-wrap: anywhere; }
  .ticket-destination small { font-size: .72rem; }
  .ticket h2 { font-size: clamp(.94rem,4vw,1.34rem); margin: 1px 0 0; line-height: 1.15; }
  .ticket-time { display: grid; gap: 2px; flex: 0 0 auto; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ticket-time strong { font-size: 1.12rem; }
  .ticket-time span { font-size: .84rem; }
  .ticket-tear { margin: 0 12px; display: flex; min-height: 39px; gap: 7px; align-items: center; border-top: 1px dashed #fff8; font-size: .8rem; }
  .drawer-expand { display: flex; justify-content: space-between; align-items: center; min-height: 44px; padding: 0 10px; border: 0; color: var(--text); background: none; cursor: pointer; text-align: left; font-weight: 650; }
  .drawer-content { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 7px 0 2px; }
  .drawer-content > p, .stop-status { padding: 8px; color: var(--text-secondary); }
  .timeline { margin: 0; padding: 0; list-style: none; }
  .timeline li { position: relative; margin-inline-start: 15px; border-inline-start: 2px solid var(--accent); padding-inline-start: 12px; }
  .timeline li::before { content: ''; position: absolute; top: 17px; left: -5px; width: 8px; height: 8px; border-radius: 100%; background: var(--accent); }
  .timeline li > :is(button,div) { display: grid; align-content: center; width: 100%; min-height: 44px; margin: 0; padding: 5px 8px; border: 0; border-radius: 10px; color: var(--text); background: none; text-align: left; }
  .timeline li.chosen > button { background: var(--surface-emphasis); font-weight: 700; }
  .timeline li button { cursor: pointer; }
  .timeline small { color: var(--text-secondary); font-size: .72rem; }
</style>
