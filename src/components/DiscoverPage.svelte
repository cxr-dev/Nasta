<script lang="ts" module>
  export type DiscoverArea = { label: string; lat: number; lon: number };

  function areaKey(area: DiscoverArea | null | undefined) {
    return area && `${area.lat}:${area.lon}:${area.label}`;
  }
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { getLocale, getT } from '../stores/localeStore.svelte';
  import { getSettings } from '../stores/settingsStore.svelte';
  import { transitService } from '../providers/init';
  import { requestLocation } from '../services/geo';
  import type { TransitStopSearchResult } from '../providers/types';
  import FeatureDiscoverySheet from './FeatureDiscoverySheet.svelte';

  let { active = true, context = null, journeyDestination = null }: {
    active?: boolean;
    context?: DiscoverArea | null;
    journeyDestination?: DiscoverArea | null;
  } = $props();

  let t = $derived(getT());
  let swedish = $derived(getLocale() === 'sv');
  let viola = $derived(getSettings().design === 'viola');
  let area = $state<DiscoverArea | null>(null);
  let chooser = $state(false);
  let chosenTab = $state<'beer' | 'events'>('beer');
  let query = $state('');
  let matches = $state<TransitStopSearchResult[]>([]);
  let searchStatus = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  let locating = $state(false);
  let locationError = $state(false);
  let trigger = $state<HTMLButtonElement>();
  let input = $state<HTMLInputElement>();
  let contextSeen: DiscoverArea | null | undefined;
  let selection = 0;
  const chooserId = $props.id();

  // A map entry changes the area explicitly. Rendering the tab or a new saved
  // journey must not take over a user's current selection or request location.
  $effect(() => {
    if (!active || context === contextSeen) return;
    if (context) {
      const wasMissing = !untrack(() => area);
      selectArea(context, !wasMissing && untrack(() => chooser));
    }
    contextSeen = context;
  });

  $effect(() => {
    const text = query.trim();
    if (!active || !chooser || text.length < 2) {
      matches = [];
      searchStatus = 'idle';
      return;
    }
    const controller = new AbortController();
    matches = [];
    searchStatus = 'loading';
    const timer = window.setTimeout(async () => {
      try {
        const results = await transitService.searchStops(text, controller.signal);
        if (controller.signal.aborted) return;
        matches = results.filter(stop => stop.locationType === 'stop' && stop.coord).slice(0, 7);
        searchStatus = 'ready';
      } catch {
        if (!controller.signal.aborted) searchStatus = 'error';
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  });

  function selectArea(next: DiscoverArea, returnFocus = true) {
    selection += 1;
    locating = false;
    locationError = false;
    area = { ...next };
    chooser = false;
    query = '';
    if (returnFocus) void tick().then(() => trigger?.focus());
  }

  function selectStop(stop: TransitStopSearchResult) {
    if (!stop.coord) return;
    selectArea({ label: stop.name, lat: stop.coord[0], lon: stop.coord[1] });
  }

  function toggleChooser() {
    chooser = !chooser;
    if (chooser) {
      void tick().then(() => input?.focus());
    } else {
      selection += 1;
      locating = false;
      locationError = false;
      query = '';
    }
  }

  async function useLocation() {
    const request = ++selection;
    locating = true;
    locationError = false;
    try {
      const position = await requestLocation();
      if (request !== selection) return;
      if (position) {
        selectArea({ label: swedish ? 'Min plats' : 'My location', lat: position[0], lon: position[1] });
      } else {
        locationError = true;
      }
    } catch {
      if (request === selection) locationError = true;
    } finally {
      if (request === selection) locating = false;
    }
  }
</script>

{#if active}
  <section class="discover" class:viola data-testid="discover-page" aria-labelledby="{chooserId}-title">
    <header>
      <h1 id="{chooserId}-title">{swedish ? 'Upptäck' : 'Explore'}</h1>
      <p>{swedish ? 'Ställen och evenemang nära dig.' : 'Find venues and events nearby.'}</p>
    </header>
    <button class="area-trigger" type="button" bind:this={trigger} aria-expanded={chooser} aria-controls={chooserId}
      onclick={toggleChooser}>
      <span class="pin" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
      </span>
      <span class="area-copy">
        <strong>{area ? (area.label === (swedish ? 'Min plats' : 'My location') ? area.label : (swedish ? 'Nära ' : 'Near ') + area.label) : (swedish ? 'Välj område' : 'Choose area')}</strong>
        <small>{swedish ? 'Byt område eller välj min plats' : 'Change area or choose my location'}</small>
      </span>
      <svg class="chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>

    <div id={chooserId} class="area-chooser" hidden={!chooser}>
      <label for="{chooserId}-search">{swedish ? 'Sök hållplats eller station' : 'Search stops or stations'}</label>
      <input id="{chooserId}-search" type="search" bind:this={input} bind:value={query}
        onkeydown={(event) => {
          if (event.key === 'Escape') { toggleChooser(); trigger?.focus(); }
          if (event.key === 'Enter' && matches.length === 1) selectStop(matches[0]);
        }} />
      {#if searchStatus === 'loading'}
        <p role="status">{t.loading}</p>
      {:else if searchStatus === 'error'}
        <p role="status">{t.nearbyLoadError}</p>
      {:else if searchStatus === 'ready'}
        {#if matches.length}
          <ul class="choices">
            {#each matches as stop (stop.id)}
              <li><button type="button" onclick={() => selectStop(stop)}>{stop.name}</button></li>
            {/each}
          </ul>
        {:else}
          <p role="status">{swedish ? 'Inga hållplatser hittades.' : 'No stops found.'}</p>
        {/if}
      {/if}
      <ul class="choices area-options">
        {#if context && areaKey(context) !== areaKey(area)}
          <li><button type="button" onclick={() => selectArea(context!)}>{swedish ? 'Vald station' : 'Selected stop'} · {context.label}</button></li>
        {/if}
        {#if journeyDestination && areaKey(journeyDestination) !== areaKey(area)}
          <li><button type="button" onclick={() => selectArea(journeyDestination!)}>{swedish ? 'Resans mål' : 'Trip destination'} · {journeyDestination.label}</button></li>
        {/if}
        <li><button type="button" disabled={locating} onclick={useLocation}>{locating ? t.nearbyLocationSearching : (swedish ? 'Använd min plats' : 'Use my location')}</button></li>
      </ul>
      {#if locationError}<p role="status">{t.nearbyLocationUnavailable}. {swedish ? 'Du kan fortfarande söka efter en station.' : 'You can still search for a station.'}</p>{/if}
    </div>

    {#if area}
      {#key areaKey(area)}
        <FeatureDiscoverySheet lat={area.lat} lon={area.lon} label={area.label}
          embedded defaultMode={chosenTab} onModeChange={(mode) => chosenTab = mode === 'events' ? 'events' : 'beer'} />
      {/key}
    {:else if !chooser}
      <p class="hint">{swedish ? 'Välj en station eller använd din plats för att se vad som finns i närheten.' : 'Pick a station or use your location to see what’s nearby.'}</p>
    {/if}
  </section>
{/if}

<style>
  .discover { width: min(100%, 46rem); box-sizing: border-box; margin: 0 auto; padding: 1.15rem clamp(1rem, 5vw, 1.6rem) calc(7rem + env(safe-area-inset-bottom, 0px)); color: var(--text); }
  header h1 { margin: 0; font-size: clamp(1.7rem, 8vw, 2.6rem); line-height: 1.08; }
  .viola header h1 { font-family: var(--font-display, 'Viola', sans-serif); letter-spacing: -.045em; }
  header p { margin: .35rem 0 1.1rem; color: var(--text-secondary); font-size: .9rem; }
  button, input { font: inherit; color: inherit; }
  .area-trigger { width: 100%; padding: .55rem .75rem; min-height: 3.5rem; border: 1px solid var(--border); border-radius: var(--radius-md, 12px); background: var(--surface); display: flex; align-items: center; gap: .65rem; cursor: pointer; margin-bottom: 1rem; text-align: left; }
  .viola .area-trigger { border-radius: 17px; }
  .pin { display: grid; place-items: center; background: var(--accent-subtle); color: var(--accent); width: 2rem; height: 2rem; border-radius: var(--radius-md, 10px); flex-shrink: 0; }
  .area-copy { display: grid; gap: .15rem; flex: 1; min-width: 0; }
  small, .chevron, .hint, .area-chooser p { color: var(--text-secondary); }
  .area-chooser { display: grid; gap: .45rem; padding: .7rem; margin-bottom: 1rem; border: 1px solid var(--border); border-radius: var(--radius-md, 12px); background: var(--surface); }
  .area-chooser[hidden] { display: none; }
  input { min-width: 0; width: 100%; padding: .5rem; min-height: 44px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); }
  .area-chooser label { font-size: .875rem; }
  .area-chooser p { margin: .3rem 0; }
  .choices { margin: 0; padding: 0; list-style: none; }
  .choices button { width: 100%; text-align: left; border: 0; background: none; padding: .45rem .2rem; min-height: 44px; cursor: pointer; }
  .choices li + li { border-top: 1px solid var(--border); }
  .area-options { border-top: 1px solid var(--border); }
  :is(button,input):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
