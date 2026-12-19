<script lang="ts">
  import { departureTrigger, type DepartureTrigger } from "../types/departureDetail";
  import type { Segment } from "../types/page";
  import type { Departure, DepartureStatus } from "../stores/departureStore.svelte";
  import { alertTriangle, handStop, tool, cloudRain, cloudSnow, cloudLightning, windIcon, snowflake, infoCircle, moonIcon, shareGlyph } from "../icons/departureIcons";
  import gsap from 'gsap';
  import RouteStopsPreview from "./RouteStopsPreview.svelte";
  import { dismissedStore } from "../stores/dismissedStore.svelte";
  import { getDepartureUrgency, getEffectiveDisruption, getLiveMinutes } from "../lib/departureDisplay";

  import { cleanStopName as stopLabel } from "../lib/stopName";
  import TransportIcon from "./TransportIcon.svelte";
  import StationDepartureCard from "./StationDepartureCard.svelte";
  import { longPress } from '../lib/longPress';

  let {
    segment,
    segmentId,
    featured = false,
    departure,
    subsequent,
    compact = false,
    hasDeparture,
    primaryDepartureText,
    siteDevs,
    isExpanded,
    isExpandable,
    topDevMessage,
    topDevType,
    userLocation,
    locationRequestInFlight,
    walkingEtaEnabled,
    openFeatureSheet,
    t,
    severity = 'normal',
    disruptionScope = null,
    isSleeping = false,
    nextDepartureTime = null,
    now = Date.now(),
    weatherSymbol = null,
    ontoggle,
    onprefetch,
    onShowRoute,
    groupingMode,
    showAllStops = false,
    onShowAllStopsChange,
    onLongPress,
    onMoreActions,
    moreActionsLabel,
    onShare,
    status,
    onRetry,
  }: {
    segment: Segment;
    segmentId?: string;
    featured?: boolean;
    departure: Departure | undefined;
    subsequent: string | null;
    compact?: boolean;
    hasDeparture: boolean;
    status?: DepartureStatus;
    onRetry?: () => void;
    primaryDepartureText: string;
    siteDevs: { message: string }[];
    isExpanded: boolean;
    isExpandable: boolean;
    topDevMessage: string;
    topDevType: string;
    userLocation: [number, number] | null;
    locationRequestInFlight: boolean;
    walkingEtaEnabled: boolean;
    openFeatureSheet?: ((segment: Segment) => void) | null;
    t: Record<string, string>;
    severity?: 'normal' | 'affected' | 'critical';
    disruptionScope?: 'departure' | 'service' | null;
    isSleeping?: boolean;
    nextDepartureTime?: string | null;
    now?: number;
    weatherSymbol?: string | null;
    ontoggle?: () => void;
    onprefetch?: () => void;
    onShowRoute?: (trigger: DepartureTrigger) => void;
    groupingMode?: string;
    showAllStops?: boolean;
    onShowAllStopsChange?: (showAll: boolean) => void;
    onLongPress?: (trigger?: HTMLElement) => void;
    onMoreActions?: (trigger: HTMLElement) => void;
    moreActionsLabel?: string;
    onShare?: () => void;
  } = $props();

  let mapPreviewModule: Promise<typeof import('./MapPreview.svelte')> | null = null;

  function loadMapPreview() {
    if (!mapPreviewModule) mapPreviewModule = import('./MapPreview.svelte');
    return mapPreviewModule;
  }

  function pillLabel(type: string, severity: string): string {
    if (severity === 'critical') {
      return t.disruptionCriticalShort ?? 'Kritisk';
    }
    if (type === 'general') return t.disruptionGeneral ?? type;
    if (type === 'protest') return t.disruptionProtest ?? type;
    if (type === 'technical') return t.disruptionTechnical ?? type;
    if (type === 'snow' || type === 'rain' || type === 'storm' || type === 'wind' || type === 'ice' || type === 'weather') return t.disruptionWeather ?? type;
    return type;
  }

  function disruptionIcon(type: string): string {
    if (type === 'protest') return handStop;
    if (type === 'technical') return tool;
    if (type === 'snow') return cloudSnow;
    if (type === 'rain') return cloudRain;
    if (type === 'storm') return cloudLightning;
    if (type === 'wind') return windIcon;
    if (type === 'ice') return snowflake;
    if (type === 'weather') return cloudRain;
    if (type === 'general') return alertTriangle;
    return infoCircle;
  }

  let weatherIconSvg = $derived(
    weatherSymbol === 'rain' ? cloudRain :
    weatherSymbol === 'snow' ? cloudSnow :
    weatherSymbol === 'thunder' ? cloudLightning :
    null
  );

  let panelEl: HTMLDivElement | undefined = $state();
  let showAllMessages = $state(false);

  let urgency = $derived(departure ? getDepartureUrgency(departure, now) : 'later');
  let effectiveDisruption = $derived(getEffectiveDisruption(severity, siteDevs.length));
  // Do not add “Snart” when the compact formatter has already rounded the
  // same departure to “Nu” (the final 45–60 seconds).
  let urgencyLabel = $derived(
    urgency === 'imminent' && departure && getLiveMinutes(departure, now) > 0
      ? (t.departureSoon ?? 'Snart')
      : ''
  );
  let disruptionLabel = $derived(
    effectiveDisruption === 'critical' && disruptionScope === 'departure'
      ? (t.cancelledDeparture ?? 'Inställd avgång')
      : effectiveDisruption === 'critical'
        ? (t.disruptionCriticalShort ?? 'Kritisk störning')
      : effectiveDisruption === 'affected'
        ? (t.disruptionAffectedShort ?? 'Påverkad trafik')
        : ''
  );
  let disruptionScopeLabel = $derived(
    disruptionScope === 'departure'
      ? (t.disruptionDepartureScope ?? 'Den här avgången')
      : disruptionScope === 'service'
        ? (t.disruptionServiceScope ?? 'Linjen')
        : ''
  );

  let accentColor = $derived(
    effectiveDisruption === 'critical' ? 'var(--color-critical)' : effectiveDisruption === 'affected' ? 'var(--color-warning)' : 'var(--accent)'
  );

  let countdownColor = $derived(
    effectiveDisruption === 'critical'
      ? 'var(--color-critical)'
      : effectiveDisruption === 'affected'
        ? 'var(--color-warning)'
        : urgency === 'later'
          ? 'var(--text)'
          : 'var(--accent)'
  );

  let pillTextColor = $derived('var(--text-on-accent)');

  let badgeBgIntensity = $derived(
    effectiveDisruption === 'critical' ? 'var(--color-critical-subtle)' : effectiveDisruption === 'affected' ? 'var(--color-warning-subtle)' : 'var(--accent-subtle)'
  );

  let cardBg = $derived(
    siteDevs.length > 0
      ? effectiveDisruption === 'critical' ? 'var(--color-critical-bg)' : effectiveDisruption === 'affected' ? 'var(--color-warning-bg)' : 'var(--surface)'
      : ''
  );

  function handleToggle() {
    ontoggle?.();
  }

  $effect(() => {
    if (!isExpanded || !panelEl) return;
    const rm = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (rm) return;
    const animation = gsap.fromTo(panelEl,
      { opacity: 0 },
      { opacity: 1, duration: 0.12, ease: 'power2.out', clearProps: 'opacity' },
    );
    return () => { animation.kill(); };
  });

  $effect(() => {
    if (!isExpanded) showAllMessages = false;
  });

  function handleContextMenu(event: MouseEvent) {
    event.preventDefault();
    onMoreActions?.(event.currentTarget as HTMLElement);
  }

  function handleContextKey(event: KeyboardEvent) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      onMoreActions?.(event.currentTarget as HTMLElement);
    }
  }
</script>

{#snippet weatherIndicator()}
  {#if weatherIconSvg}
    <svg viewBox="0 0 24 24" fill="none" class="weather-indicator" aria-label={weatherSymbol === 'rain' ? 'Rain' : weatherSymbol === 'snow' ? 'Snow' : 'Thunder'}>
      <g>{@html weatherIconSvg}</g>
    </svg>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="departure-card"
  class:compact
  data-segment-id={segmentId}
  class:expanded={isExpanded}
  class:has-disruption={siteDevs.length > 0}
  class:featured
  style:background={compact ? undefined : cardBg}
  data-testid="segment-row"
  role="group"
  use:longPress={{ onLongPress: (event) => {
    if (!isExpanded) {
      const card = event.target instanceof HTMLElement ? event.target.closest('.departure-card') : null;
      const target = card?.querySelector<HTMLElement>('.card-main') ?? null;
      onLongPress?.(target ?? undefined);
    }
  } }}
  oncontextmenu={handleContextMenu}
  onkeydown={handleContextKey}
>
  {#if compact || groupingMode === 'station'}
    <StationDepartureCard
      destination={stopLabel(segment.direction?.destination)}
      {compact}
      origin={compact && groupingMode !== 'station' ? stopLabel(segment.fromStop.name) : ''}
      followingLabel={t.followingDepartures}
      sleepingLabel={t.sleeping}
      weather={compact && groupingMode !== 'station' && weatherIconSvg ? weatherIndicator : undefined}
      {featured}
      line={segment.line}
      transportType={segment.transportType}
      scheduledTime={subsequent ?? ''}
      countdown={hasDeparture ? primaryDepartureText : '—'}
      {urgencyLabel}
      countdownColor={countdownColor}
      badgeBackground={badgeBgIntensity}
      isArrivingNow={urgency === 'now'}
      {isSleeping}
      {nextDepartureTime}
      {disruptionLabel}
      isCritical={effectiveDisruption === 'critical'}
      interactive
      isExpanded={isExpanded}
      controls={isExpandable ? segment.id : undefined}
      onactivate={() => { if (isExpandable) handleToggle(); }}
      {onprefetch}
    />
  {:else}
  <button
    class="card-main"
    type="button"
    aria-expanded={isExpanded}
    aria-controls={isExpandable ? segment.id : undefined}
    onclick={() => { if (isExpandable) handleToggle(); }}
  >
      <div class="icon-badge" style="background: {badgeBgIntensity}">
        <TransportIcon type={segment.transportType} size={18} />
      </div>
      <div class="meta-col">
        <span class="route-number" data-testid="segment-line">{segment.line}</span>
        <span class="from-stop">{stopLabel(segment.fromStop.name)}</span>
        <span class="to-dest"><span class="route-arrow">→</span> {stopLabel(segment.direction?.destination)}</span>
        {#if disruptionLabel}
          <span class="disruption-summary" class:critical={effectiveDisruption === 'critical'}>
            <span class="status-dot" aria-hidden="true"></span>
            {disruptionLabel}
          </span>
        {/if}
      </div>
      <div class="time-col">
        {#if isSleeping}
          <svg viewBox="0 0 24 24" fill="none" class="moon-icon" aria-label={t.sleeping ?? 'Sleeping'}>
            <g>{@html moonIcon}</g>
          </svg>
          {#if nextDepartureTime}
            <span class="sleep-next">{nextDepartureTime}</span>
          {/if}
        {:else if hasDeparture}
          {#if urgencyLabel}
            <span class="urgency-label">{urgencyLabel}</span>
          {/if}
          <span class="countdown" class:arriving-now={urgency === 'now'} style={`color: ${featured ? '#fff8ee' : countdownColor}`} data-testid="countdown-minutes">
            {primaryDepartureText}
          </span>
          {#if subsequent}
            <span class="clock-times">{subsequent}</span>
          {/if}
        {:else}
          <span class="em-dash">—</span>
        {/if}
        {@render weatherIndicator()}
      </div>
  </button>
  {/if}

  {#if status && (status.pending && !hasDeparture || ['stale', 'recent', 'unavailable', 'timetable'].includes(status.freshness))}
    <div class="departure-status" aria-live="polite" aria-busy={status.pending ?? false}>
      <span>{status.pending && !hasDeparture ? t.loading : status.freshness === 'unavailable' ? t.departuresUnavailable : status.freshness === 'timetable' ? t.timetable : t.timesMayHaveChanged}</span>
      {#if status.canRetry && !status.pending}
        <button class="retry-departure" onclick={onRetry}>{t.retry}</button>
      {/if}
    </div>
  {/if}

  {#if isExpanded}
    <div class="card-controls" role="group" aria-label={t.cardControls ?? 'Card actions'}>
      <button
        type="button"
        class="inline-action share-inline"
        aria-label={t.shareDeparture ?? 'Share departure'}
        onpointerdown={(event) => event.stopPropagation()}
        onclick={(event) => { event.stopPropagation(); onShare?.(); }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">{@html shareGlyph}</svg>
      </button>
      <button
        type="button"
        class="inline-action more-inline"
        aria-label={moreActionsLabel ?? `${t.moreActions ?? 'More actions'} for ${segment.line}`}
        onclick={(event) => { event.stopPropagation(); onMoreActions?.(event.currentTarget as HTMLElement); }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" />
        </svg>
      </button>
    </div>
  {/if}

  {#if siteDevs.length > 0}
    <div
      class="disrupt-strip"
      class:expanded={isExpanded}
      style="--strip-color: {accentColor}; --pill-text-color: {pillTextColor}"
    >
      <svg viewBox="0 0 24 24" fill="none" class="disrupt-icon">
        <g>{@html disruptionIcon(topDevType)}</g>
      </svg>
      {#if isExpanded}
        <div class="disrupt-body">
          {#each siteDevs.slice(0, showAllMessages ? siteDevs.length : 3) as dev (dev.message)}
            <span class="disrupt-msg-line">{dev.message}</span>
          {/each}
          {#if siteDevs.length > 3}
            <button
              type="button"
              class="show-all-btn"
              onclick={() => { showAllMessages = !showAllMessages; }}
            >
              {showAllMessages
                ? (t.showLess ?? 'Show less')
                : (t.showNMore ?? '+{n} more').replace('{n}', String(siteDevs.length - 3))}
            </button>
      {/if}
      {#if weatherIconSvg && groupingMode !== 'station'}
        <svg viewBox="0 0 24 24" fill="none" class="weather-indicator" aria-label={weatherSymbol === 'rain' ? 'Rain' : weatherSymbol === 'snow' ? 'Snow' : 'Thunder'}>
          <g>{@html weatherIconSvg}</g>
        </svg>
      {/if}
    </div>
      {:else}
        <span class="disrupt-msg">{topDevMessage}</span>
      {/if}
      {#if disruptionScopeLabel}
        <span class="disrupt-scope">{disruptionScopeLabel}</span>
      {/if}
      <span class="disrupt-pill">{pillLabel(topDevType, severity)}</span>
      {#if !isExpanded}
        <span class="disrupt-count">{siteDevs.length}</span>
      {/if}
      <button
        type="button"
        class="disrupt-dismiss"
        aria-label={topDevType === "general" ? 'Hide notice' : 'Dismiss'}
        onclick={(e: Event) => { e.stopPropagation(); e.preventDefault(); for (const dev of siteDevs) dismissedStore.dismissMessage(dev.message); }}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="10" height="10">
          <path d="M4 4l8 8M12 4l-8 8"/>
        </svg>
      </button>
    </div>
  {/if}

  <!-- toolbar moved inside expanded panel to avoid overlapping collapsed content -->

  {#if isExpanded}
    <div bind:this={panelEl} class="expanded-panel" id={segment.id}>
        <div class="expanded-actions">
          {#if onShowRoute}
            <button type="button" class="trip-route-cta" onclick={(event) => { event.stopPropagation(); onShowRoute?.(departureTrigger(event)); }}>
              <span>{t.tripShowRoute}</span><span aria-hidden="true">→</span>
            </button>
          {/if}
          <RouteStopsPreview {segment} showAll={showAllStops} onShowAllChange={onShowAllStopsChange} />
          {#await loadMapPreview() then { default: MapPreview }}
            <MapPreview
              {segment}
              {userLocation}
              {locationRequestInFlight}
              {walkingEtaEnabled}
              {openFeatureSheet}
              {t}
            />
          {/await}
        </div>
    </div>
  {/if}
</div>

<style>
  .trip-route-cta { display: flex; justify-content: space-between; align-items: center; width: 100%; min-height: 44px; margin-bottom: 8px; padding: 0 12px; border: 1px solid var(--border); border-radius: 12px; color: var(--text); background: var(--surface-emphasis); cursor: pointer; font-weight: 650; }

  .departure-status {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 16px 8px;
    color: var(--text-secondary);
    font-size: 12px;
  }
  .retry-departure {
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    background: var(--surface-emphasis);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }

  .departure-card {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--surface);
    position: relative;
    border: 1px solid var(--border);
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .departure-card.compact {
    border: 0;
    border-radius: 0;
    background: transparent;
  }
  .departure-card.compact.expanded {
    background: var(--surface);
  }
  .departure-card.compact:focus-within { outline-offset: -2px; }
  .departure-card.featured { border-color: var(--departure-ticket, #FA531D); background: radial-gradient(circle at 0 78%, var(--bg) 0 8px, transparent 8.5px), radial-gradient(circle at 100% 78%, var(--bg) 0 8px, transparent 8.5px), var(--departure-ticket, #FA531D) !important; color: var(--departure-ticket-text, #301006); box-shadow: 0 8px 20px var(--shadow-tint); }
  .departure-card.featured .card-main, .departure-card.featured .from-stop, .departure-card.featured .countdown, .departure-card.featured .route-number, .departure-card.featured .to-dest, .departure-card.featured .clock-times, .departure-card.featured .urgency-label, .departure-card.featured .em-dash { color: var(--departure-ticket-text, #301006); }
  .departure-card.featured .icon-badge { background: rgba(255,248,238,.72) !important; color: #9f351b; }
  .departure-card.featured .disruption-summary { color: var(--departure-ticket-text, #301006); }
  .departure-card.featured .departure-status { background: var(--surface); color: var(--text-secondary); }
  .departure-card.has-disruption {
    border-color: var(--border);
  }
  .departure-card.expanded {
    border-color: var(--accent-subtle);
  }

  .card-main {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    min-height: 58px;
    width: 100%;
    padding: 10px var(--transit-card-padding-inline);
    gap: 10px;
    background: transparent;
    border: none;
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
  .card-main:active {
    opacity: 0.95;
  }

  .icon-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    min-width: 32px;
    border-radius: var(--radius-sm);
    flex-shrink: 0;
    color: var(--accent);
  }

  .meta-col {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    flex: 1;
    gap: 2px;
  }
  .route-number {
    font-size: 19px;
    font-weight: 900;
    color: var(--text);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .from-stop {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    line-height: 1.3;
  }
  .to-dest {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    overflow: hidden;
    line-height: 1.3;
  }

  .disruption-summary {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    overflow: hidden;
    color: var(--color-warning);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .disruption-summary.critical {
    color: var(--color-critical);
  }
  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
    background: currentColor;
  }
  .route-arrow {
    color: var(--accent);
    font-weight: 700;
  }
  .weather-indicator {
    display: inline-flex;
    width: 12px;
    height: 12px;
    margin-top: 3px;
    align-self: flex-end;
    color: var(--text-muted);
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex-shrink: 0;
    animation: weather-fade-in 0.15s ease;
  }

  @keyframes weather-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .weather-indicator,
    .countdown.arriving-now {
      animation: none;
    }
  }

  .time-col {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-end;
    gap: 2px;
    flex-shrink: 0;
    min-width: 58px;
    padding-left: 4px;
    position: relative;
  }
  .urgency-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent);
    font-size: 10px;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .countdown {
    font-family: 'Neue Machina', sans-serif;
    font-size: 34px;
    font-weight: 900;
    letter-spacing: clamp(-1.8px, -0.04em, -1.2px);
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .countdown.arriving-now {
    animation: urgency-arrival 160ms ease-out;
  }

  @keyframes urgency-arrival {
    from { opacity: 0.35; transform: translateY(2px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .clock-times {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    line-height: 1;
  }
  .em-dash {
    font-family: 'Neue Machina', sans-serif;
    font-size: 28px;
    font-weight: 300;
    color: var(--text-ghost);
    letter-spacing: 0;
    line-height: 1;
  }
  .moon-icon {
    width: 26px;
    height: 26px;
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .sleep-next {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    line-height: 1;
    text-align: right;
  }
  .disrupt-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px 10px 18px;
    border-top: 1px solid color-mix(in oklch, var(--strip-color) 20%, var(--border));
    font-size: 12px;
    line-height: 1.3;
    background: color-mix(in oklch, var(--strip-color) 8%, var(--surface));
  }
  .disrupt-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--strip-color);
  }
  .disrupt-msg {
    flex: 1;
    min-width: 0;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .disrupt-scope {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 700;
    white-space: nowrap;
  }
  .disrupt-pill {
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--pill-text-color);
    padding: 2px 7px;
    border-radius: var(--radius-md);
    flex-shrink: 0;
    line-height: 1.2;
    background: var(--strip-color);
  }
  .disrupt-count {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-muted);
    flex-shrink: 0;
    line-height: 1;
    padding-left: 2px;
  }
  .disrupt-strip.expanded {
    align-items: flex-start;
  }
  .disrupt-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .disrupt-msg-line {
    display: block;
    color: var(--text);
    line-height: 1.3;
  }
  .disrupt-msg-line + .disrupt-msg-line {
    margin-top: 2px;
  }
  .show-all-btn {
    background: transparent;
    border: none;
    padding: 0;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    color: var(--strip-color);
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
    opacity: 0.8;
    align-self: flex-start;
  }
  .show-all-btn:hover {
    opacity: 1;
  }

  .expanded-panel {
    overflow: hidden;
  }
  .inline-action {
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 0;
  }
  .inline-action:hover,
  .inline-action:focus-visible {
    background: var(--accent-subtle);
    color: var(--accent);
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .expanded-panel {
    overflow: hidden;
    position: relative;
  }
  .card-controls {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    width: 100%;
    min-height: 48px;
    padding: 0 var(--transit-card-padding-inline) 4px;
    box-sizing: border-box;
  }
  .expanded-panel > .expanded-actions {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
    padding: 10px var(--transit-card-padding-inline) 14px;
  }

  /* ── Tablet: larger type for distance viewing ── */
  @media (min-width: 768px) {
    .countdown {
      font-size: clamp(34px, 5vw, 44px);
    }

    .route-number {
      font-size: clamp(19px, 2.5vw, 24px);
    }

    .card-main {
      padding: 12px var(--transit-card-padding-inline);
      gap: 12px;
    }
  }
</style>
