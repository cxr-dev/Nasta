<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { TransitStopSearchResult } from '../providers/types';
  import type { LocationSnapshot } from '../services/geo';
  import { getSettings } from '../stores/settingsStore.svelte';
  import { getT } from '../stores/localeStore.svelte';
  import { resolveTheme } from '../themes';
  import { transportIcons } from '../icons/transport';
  import { primaryStopMode } from '../lib/nearbyTransport';
  import { getTransportType } from '../lib/getTransportType';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

  let mapModulePromise: Promise<typeof import('maplibre-gl')> | null = null;

  function loadMapModule(): Promise<typeof import('maplibre-gl')> {
    if (!mapModulePromise) {
      mapModulePromise = Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl.css'),
      ]).then(([module]) => module).catch((error) => {
        mapModulePromise = null;
        throw error;
      });
    }
    return mapModulePromise;
  }

  const LIGHT_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
  const DARK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

  let { active, retainOnDeactivate = false, location, stops = [], selectedId = null, boardStop = null, includeLocationWithBoardStop = false, interactionMode = 'embedded', resetViewToken = 0, overviewZoom = 14.2, label, locationLabel = 'You are here', route = [], routeGeometry = [], routeDetail = false, routeApproximate = false, routeBottomFraction = 0, center = null, fitStops = false, showLocationMarker = true, markerStyle = 'dot', markerDetail, focusStop = null, onSelectStop, onLoading, onReady, onFatalError }: {
    active: boolean; retainOnDeactivate?: boolean; location: LocationSnapshot; stops?: TransitStopSearchResult[]; selectedId?: string | null;
    boardStop?: TransitStopSearchResult | null; includeLocationWithBoardStop?: boolean; interactionMode?: 'embedded' | 'fullscreen'; resetViewToken?: number; overviewZoom?: number; label: string; locationLabel?: string; route?: Array<{ name: string; coord: [number, number] | null }>; routeGeometry?: Array<[number, number]>; routeDetail?: boolean; routeApproximate?: boolean; routeBottomFraction?: number; center?: [number, number] | null; fitStops?: boolean; showLocationMarker?: boolean; markerStyle?: 'dot' | 'icon' | 'label' | 'selected-label'; markerDetail?: (stop: TransitStopSearchResult) => string; focusStop?: { coord: [number, number]; revealOnly: boolean; maxVisibleFraction?: number } | null; onSelectStop?: (stop: TransitStopSearchResult) => void;
    onLoading?: () => void; onReady?: () => void; onFatalError?: () => void;
  } = $props();

  let host = $state<HTMLDivElement>();
  let maplibregl: any = null;
  let map: any = null;
  let ready = $state(false);
  let markers: any[] = [];
  let resizeObserver: ResizeObserver | null = null;
  let resizeFrame: number | null = null;
  let loadWatchdog: number | null = null;
  let loading = false;
  let systemDark = $state(false);
  let currentStyle = '';
  let currentDesign = '';
  let lastCenter: [number, number] | null = null;
  let handledResetViewToken = 0;
  let handledFocusStop: typeof focusStop = null;
  let setupGeneration = 0;

  function styleUrl() {
    return resolveTheme(getSettings().theme ?? 'system', systemDark) === 'dark' ? DARK_STYLE : LIGHT_STYLE;
  }
  function reportFatalError() { onFatalError?.(); }
  function watchForMapLoad() {
    if (loadWatchdog !== null) window.clearTimeout(loadWatchdog);
    loadWatchdog = window.setTimeout(() => {
      loadWatchdog = null;
      if (!ready) reportFatalError();
    }, 10000);
  }
  function finishMapLoad() {
    if (loadWatchdog !== null) window.clearTimeout(loadWatchdog);
    loadWatchdog = null;
    ready = true;
    applyMapPalette();
    updateRouteLabels();
    updateMarkers();
    resize();
    collapseAttribution();
    onReady?.();
  }
  function applyMapPalette() {
    if (getSettings().design !== 'viola') return;
    const style = getComputedStyle(document.documentElement);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const dark = resolveTheme(getSettings().theme, systemDark) === 'dark';
    const fills: Record<string, string> = {
      landcover: dark ? '#38422E' : '#BEC9AD',
      park_national_park: dark ? '#38422E' : '#BEC9AD',
      park_nature_reserve: dark ? '#38422E' : '#BEC9AD',
      landuse_residential: token('--journey-map-bg'),
      landuse: token('--journey-map-bg'),
      water: token('--journey-map-water'),
      water_shadow: token('--journey-map-water'),
      building: token('--journey-map-quiet'),
      'building-top': token('--journey-map-quiet'),
    };
    for (const layer of map.getStyle?.().layers ?? []) {
      if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', token('--journey-map-bg'));
      if (layer.type === 'fill' && fills[layer.id]) map.setPaintProperty(layer.id, 'fill-color', fills[layer.id]);
      if (layer.type === 'line' && /^(highway|road|bridge|tunnel)/.test(layer.id)) {
        map.setPaintProperty(layer.id, 'line-color', token('--journey-map-road'));
      }
    }
  }
  function teardown() {
    setupGeneration += 1;
    if (loadWatchdog !== null) window.clearTimeout(loadWatchdog);
    loadWatchdog = null;
    ready = false;
    handledFocusStop = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    markers.forEach((marker) => marker.remove());
    markers = [];
    try { map?.remove(); } catch { /* Map cleanup is best effort. */ }
    map = null;
  }
  function resize() {
    if (!map || resizeFrame !== null) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;
      try { map?.resize?.(); fitStopBounds(); } catch { reportFatalError(); }
    });
  }
  function setMapInteractionMode(mode: 'embedded' | 'fullscreen') {
    if (!map) return;
    const enabled = mode === 'fullscreen';
    for (const handler of [map.dragPan, map.scrollZoom, map.touchZoomRotate]) {
      if (enabled) handler?.enable?.();
      else handler?.disable?.();
    }
    map.touchZoomRotate?.disableRotation?.();
    map.dragRotate?.disable?.();
    map.doubleClickZoom?.disable?.();
    map.keyboard?.disable?.();
  }
  function markerElement(stop: TransitStopSearchResult, selected: boolean) {
    const interactive = Boolean(onSelectStop);
    const element = document.createElement(interactive ? 'button' : 'div');
    if (element instanceof HTMLButtonElement) element.type = 'button';
    const showLabel = markerStyle === 'label' || (markerStyle === 'selected-label' && selected);
    const showIcon = markerStyle === 'icon' || showLabel;
    element.className = `nearby-stop-marker${selected ? ' selected' : ''}${showLabel ? ' nearby-stop-marker-card' : ''}${markerStyle === 'icon' ? ' nearby-stop-marker-icon' : ''}`;
    const mode = primaryStopMode(stop.modes);
    const major = mode === 'metro' || mode === 'train' || mode === 'tram';
    if (markerStyle === 'icon') {
      element.style.zIndex = selected ? '4' : major ? '3' : '1';
      if (mode) element.dataset.mode = mode;
    }
    element.setAttribute('aria-label', stop.name);
    if (showIcon && stop.modes.length) {
      const t = getT();
      const names = { bus: t.transportBus, metro: t.transportMetro, train: t.transportTrain, tram: t.transportTram, boat: t.transportBoat };
      element.setAttribute('aria-description', [...new Set(stop.modes.map((item) => names[getTransportType(item)]))].join(', '));
    }
    element.title = stop.name;
    if (showLabel) element.style.zIndex = selected ? '2' : '1';
    if (!interactive) element.setAttribute('role', 'img');
    const dot = document.createElement('span');
    dot.className = 'nearby-stop-marker-dot';
    dot.setAttribute('aria-hidden', 'true');
    const center = document.createElement('span');
    center.className = 'nearby-stop-marker-center';
    center.setAttribute('aria-hidden', 'true');
    if (showIcon) {
      if (mode === 'metro') {
        dot.textContent = 'T';
        if (markerStyle === 'icon' && stop.modes.includes('train')) {
          element.classList.add('nearby-stop-marker-interchange');
          const train = transportIcons.train;
          dot.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><g transform="' + train.transform + '">' + train.body + '</g></svg>');
        }
      } else if (mode) {
        const icon = transportIcons[getTransportType(mode)];
        dot.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><g transform="' + icon.transform + '">' + icon.body + '</g></svg>';
      } else {
        dot.textContent = '•';
      }
    }
    if (showLabel) {
      const copy = document.createElement('span');
      copy.className = 'nearby-stop-marker-copy';
      const name = document.createElement('span');
      name.className = 'nearby-stop-marker-name';
      name.textContent = stop.name;
      copy.append(name);
      const detailText = markerDetail?.(stop);
      if (detailText) {
        const detail = document.createElement('small');
        detail.textContent = detailText;
        copy.append(detail);
      }
      element.append(dot, copy);
    } else if (showIcon) {
      element.append(dot);
    } else {
      element.append(dot, center);
    }
    if (interactive) {
      if (markerStyle === 'icon') element.setAttribute('aria-pressed', String(selected));
      element.addEventListener('click', () => onSelectStop?.(stop));
    }
    return element;
  }
  function locationElement() {
    const element = document.createElement('div');
    element.className = 'nearby-user-marker';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', locationLabel);
    element.title = locationLabel;
    element.style.zIndex = '2';
    const dot = document.createElement('span');
    dot.className = 'nearby-user-marker-dot';
    dot.setAttribute('aria-hidden', 'true');
    const caption = document.createElement('span');
    caption.className = 'nearby-user-marker-label';
    caption.textContent = locationLabel;
    caption.setAttribute('aria-hidden', 'true');
    element.append(dot, caption);
    return element;
  }
  function collapseAttribution() {
    const container = map?.getContainer?.() as HTMLElement | undefined;
    const control = container?.querySelector<HTMLElement>('.maplibregl-ctrl-attrib');
    control?.classList.remove('maplibregl-compact-show');
    control?.querySelector<HTMLButtonElement>('button')?.blur();
  }
  const ROUTE_SOURCE_ID = 'route-preview-source';
  const ROUTE_CASING_LAYER_ID = 'route-preview-casing';
  const ROUTE_LAYER_ID = 'route-preview-line';

  function clearRouteLayer() {
    if (!map) return;
    try { if (map.getLayer(ROUTE_LAYER_ID)) map.removeLayer(ROUTE_LAYER_ID); } catch { /* best effort */ }
    try { if (map.getLayer(ROUTE_CASING_LAYER_ID)) map.removeLayer(ROUTE_CASING_LAYER_ID); } catch { /* best effort */ }
    try { if (map.getSource(ROUTE_SOURCE_ID)) map.removeSource(ROUTE_SOURCE_ID); } catch { /* best effort */ }
  }

  let detailRoutePath: SVGPathElement | null = null;
  let detailRouteCasing: SVGPathElement | null = null;

  // Project the known SL shape on the same camera as the markers. In the
  // detail view this avoids waiting for a worker tile to reveal the line.
  function drawDetailRoute() {
    if (!map || !ready || !routeDetail) return;
    if (!detailRoutePath?.isConnected) {
      const container = map.getCanvasContainer?.();
      if (!container) return;
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.classList.add('trip-route-overlay');
      svg.setAttribute('aria-hidden', 'true');
      detailRouteCasing = document.createElementNS(ns, 'path');
      detailRouteCasing.classList.add('trip-route-casing');
      detailRoutePath = document.createElementNS(ns, 'path');
      detailRoutePath.classList.add('trip-route-path');
      svg.append(detailRouteCasing, detailRoutePath);
      container.insertBefore(svg, container.querySelector('.maplibregl-marker'));
    }
    const coords = (routeGeometry.length >= 2 ? routeGeometry : route.map(p => p.coord))
      .filter((point): point is [number, number] => !!point && point.every(Number.isFinite));
    const d = coords.length < 2 ? '' : coords.map(([lat, lon], i) => {
      const { x, y } = map.project([lon, lat]);
      return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(' ');
    detailRouteCasing?.setAttribute('d', d);
    detailRoutePath.setAttribute('d', d);
    detailRoutePath.classList.toggle('approximate', routeApproximate);
    detailRouteCasing?.classList.toggle('approximate', routeApproximate);
  }

  function drawRoute() {
    if (!map || !ready || !maplibregl) return;
    if (routeDetail) { drawDetailRoute(); return; }
    const coords = (routeGeometry.length >= 2 ? routeGeometry : route.map((p) => p.coord))
      .filter((c): c is [number, number] => !!c && c.every(Number.isFinite));
    if (coords.length < 2) {
      clearRouteLayer();
      return;
    }
    clearRouteLayer();
    const lngLats = coords.map(([lat, lon]) => [lon, lat]);
    try {
      map.addSource(ROUTE_SOURCE_ID, {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: lngLats },
        },
      });
      map.addLayer({
        id: ROUTE_CASING_LAYER_ID,
        source: ROUTE_SOURCE_ID,
        type: 'line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': document.documentElement.dataset.theme === 'dark' ? '#36180F' : '#FFF7EC',
          'line-width': 9,
          'line-opacity': 0.92,
        },
      });
      map.addLayer({
        id: ROUTE_LAYER_ID,
        source: ROUTE_SOURCE_ID,
        type: 'line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': document.documentElement.dataset.theme === 'dark' ? '#FF9A70' : '#B7350A',
          'line-width': 4.5,
          'line-opacity': 0.92,
        },
      });
    } catch { clearRouteLayer(); }
  }

  function routeMarkerElement(name: string) {
    const element = document.createElement('div');
    element.className = 'nearby-stop-marker route-stop-marker';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', name);
    const dot = document.createElement('span');
    dot.className = 'nearby-stop-marker-dot';
    dot.setAttribute('aria-hidden', 'true');
    element.append(dot);
    return element;
  }

  function detailMarker(stop: TransitStopSearchResult, index: number) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'trip-map-pin';
    const important = index === 0 || index === 1 || index === stops.length - 1;
    button.classList.toggle('key-stop', important);
    button.classList.toggle('selected', stop.id === selectedId);
    button.setAttribute('aria-label', stop.name);
    button.setAttribute('aria-pressed', String(stop.id === selectedId));
    const dot = document.createElement('span');
    dot.className = 'trip-pin-dot';
    const label = document.createElement('span');
    label.className = 'trip-pin-label';
    label.textContent = stop.name;
    button.append(dot, label);
    button.addEventListener('click', event => { event.stopPropagation(); onSelectStop?.(stop); });
    return button;
  }
  function updateRouteLabels() {
    if (routeDetail && typeof map?.getZoom === 'function') host?.classList.toggle('show-route-labels', map.getZoom() >= 15);
  }

  function updateMarkers() {
    if (!map || !ready || !maplibregl) return;
    markers.forEach((marker) => {
      try { marker.remove(); } catch { /* Continue removing the remaining markers. */ }
    });
    markers = [];
    if (showLocationMarker && (!boardStop || includeLocationWithBoardStop) && location.position && location.position.every(Number.isFinite)) {
      try {
        markers.push(new maplibregl.Marker({ element: locationElement() })
          .setLngLat([location.position[1], location.position[0]]).addTo(map));
      } catch { /* A bad location marker must not suppress stop markers. */ }
    }
    for (const [index, stop] of (boardStop ? [boardStop] : stops).entries()) {
      if (!stop.coord || !stop.coord.every(Number.isFinite)) continue;
      try {
        const offset = markerStyle === 'label' ? [0, index === 0 ? 32 : -20] : [0, 0];
        markers.push(new maplibregl.Marker({ element: routeDetail ? detailMarker(stop, index) : markerElement(stop, stop.id === selectedId || Boolean(boardStop)), offset })
          .setLngLat([stop.coord[1], stop.coord[0]]).addTo(map));
      } catch { /* One bad stop must not suppress the remaining markers. */ }
    }
    drawRoute();
    fitStopBounds();
    if (!routeDetail && routeGeometry.length < 2 && route.length > 0) {
      for (const point of route) {
        if (!point.coord || !point.coord.every(Number.isFinite)) continue;
        try {
          markers.push(new maplibregl.Marker({ element: routeMarkerElement(point.name) })
            .setLngLat([point.coord[1], point.coord[0]]).addTo(map));
        } catch { /* One bad route point must not suppress the others. */ }
      }
    }
  }
  function fitStopBounds() {
    if (!fitStops || !ready || !map || !maplibregl || boardStop || stops.length < 2) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const stop of stops) if (stop.coord) bounds.extend([stop.coord[1], stop.coord[0]]);
    map.fitBounds(bounds, { padding: { top: 65, bottom: 70, left: 90, right: 90 }, maxZoom: 14.2, duration: 0 });
  }
  async function setup() {
    if (!active || loading || map || !host) return;
    const mapCenter = boardStop?.coord ?? center ?? location.position;
    if (!mapCenter || !mapCenter.every(Number.isFinite) || !host.isConnected) return;
    const generation = ++setupGeneration;
    loading = true;
    onLoading?.();
    try {
      const module = await loadMapModule();
      if (generation !== setupGeneration || !active || map || !host?.isConnected) return;
      module.setWorkerUrl(workerUrl);
      maplibregl = module;
      currentStyle = styleUrl();
      currentDesign = getSettings().design;
      map = new module.Map({ container: host, style: currentStyle, center: [mapCenter[1], mapCenter[0]], zoom: boardStop ? 15.5 : overviewZoom, fadeDuration: 0, attributionControl: false, dragPan: false, scrollZoom: false, doubleClickZoom: false, touchZoomRotate: false, dragRotate: false, keyboard: false });
      watchForMapLoad();
      lastCenter = mapCenter;
      map.addControl(new module.AttributionControl({ compact: true }), 'bottom-right');
      setMapInteractionMode(interactionMode);
      map.on('error', (event: { sourceId?: string; error?: unknown }) => {
        if (event?.sourceId || !event?.error || typeof map?.isStyleLoaded !== 'function') return;
        if (!map.isStyleLoaded()) reportFatalError();
      });
      map.once?.('idle', collapseAttribution);
      if (routeDetail) {
        map.on('zoomend', updateRouteLabels);
        map.on('move', drawDetailRoute);
        map.on('resize', drawDetailRoute);
      }
      const initialize = () => finishMapLoad();
      map.on('load', initialize); map.on('style.load', initialize);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);
      }
    } catch { reportFatalError(); }
    finally { loading = false; }
  }

  $effect(() => {
    if (!active) {
      if (!retainOnDeactivate) teardown();
      return;
    }
    host; boardStop?.id; center?.[0]; center?.[1]; location.position;
    void setup();
    resize();
  });
  $effect(() => {
    const mapCenter = boardStop?.coord ?? center ?? location.position;
    if (!active || !map || !mapCenter || !mapCenter.every(Number.isFinite)) return;
    if (lastCenter?.[0] === mapCenter[0] && lastCenter?.[1] === mapCenter[1]) return;
    lastCenter = mapCenter;
    try { map.jumpTo?.({ center: [mapCenter[1], mapCenter[0]], zoom: boardStop ? 15.5 : overviewZoom }); }
    catch { reportFatalError(); }
  });
  $effect(() => { active; stops; selectedId; boardStop; includeLocationWithBoardStop; route; routeGeometry; routeDetail; routeApproximate; center; fitStops; location.position; markerStyle; markerDetail; showLocationMarker; if (active) updateMarkers(); });
  $effect(() => { setMapInteractionMode(interactionMode); resize(); });
  $effect(() => {
    const target = focusStop;
    if (!target || handledFocusStop === target || !ready || !active || !map || interactionMode !== 'fullscreen') return;
    const frame = requestAnimationFrame(() => {
      if (!map || !host) return;
      handledFocusStop = target;
      const lngLat = [target.coord[1], target.coord[0]];
      const point = map.project(lngLat);
      const { clientWidth: width, clientHeight: height } = host;
      if (target.revealOnly && point.x >= 40 && point.x <= width - 58 && point.y >= 72 && point.y <= height * (target.maxVisibleFraction ?? .48)) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      map.easeTo({ center: lngLat, offset: [0, -Math.round(height * .18)], duration: reduced ? 0 : 210 });
    });
    return () => cancelAnimationFrame(frame);
  });
  $effect(() => {
    const token = resetViewToken;
    if (!token || token === handledResetViewToken || !ready || !map) return;
    handledResetViewToken = token;
    const routeCoords = (routeGeometry.length >= 2 ? routeGeometry : route.map((p) => p.coord))
      .filter((c): c is [number, number] => !!c && c.every(Number.isFinite));
    try {
      if (routeCoords.length >= 2 && map.fitBounds) {
        const bounds = new maplibregl.LngLatBounds();
        for (const [lat, lon] of routeCoords) bounds.extend([lon, lat]);
        const padding = routeBottomFraction && host
          ? { top: 106, left: 30, right: 30, bottom: Math.round(host.clientHeight * routeBottomFraction) }
          : 36;
        map.fitBounds(bounds, { padding, maxZoom: 15.5, ...(routeDetail ? { duration: 0 } : {}) });
      } else {
        const mapCenter = boardStop?.coord ?? center ?? location.position;
        if (!mapCenter) return;
        map.jumpTo?.({ center: [mapCenter[1], mapCenter[0]], zoom: boardStop ? 15.5 : overviewZoom });
      }
    } catch { reportFatalError(); }
  });
  $effect(() => {
    const nextStyle = styleUrl();
    const nextDesign = getSettings().design;
    if (map && (nextStyle !== currentStyle || nextDesign !== currentDesign)) {
      currentStyle = nextStyle;
      currentDesign = nextDesign;
      ready = false;
      onLoading?.();
      watchForMapLoad();
      try { map.setStyle?.(nextStyle); } catch { reportFatalError(); }
    }
  });
  onMount(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => { systemDark = media.matches; };
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  });
  onDestroy(() => {
    teardown();
    if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
  });
</script>

<div class="nearby-map" class:fullscreen={interactionMode === 'fullscreen'} bind:this={host} role="group" aria-label={label} aria-busy={!ready}></div>

<style>
  .nearby-map { position: absolute; inset: 0; touch-action: pan-y pinch-zoom; }
  .nearby-map.fullscreen { touch-action: none; }
  :global(.trip-route-overlay) { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
  :global(.trip-route-casing), :global(.trip-route-path) { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  :global(.trip-route-casing) { stroke: #542718; stroke-width: 8; }
  :global(.trip-route-path) { stroke: #ff9a70; stroke-width: 4; }
  :global(.trip-route-path.approximate), :global(.trip-route-casing.approximate) { stroke-dasharray: 8 9; }
  :global(.trip-map-pin) { width: 44px; height: 44px; padding: 0; border: 0; color: var(--text); background: transparent; display: grid; place-items: center; cursor: pointer; }
  :global(.trip-pin-dot) { width: 8px; height: 8px; border: 2px solid #fff4e8; border-radius: 100%; background: #ad482f; box-shadow: 0 0 0 1px #452015; }
  :global(.trip-map-pin.key-stop .trip-pin-dot) { width: 12px; height: 12px; }
  :global(.trip-map-pin.selected) { z-index: 3; }
  :global(.trip-map-pin.selected .trip-pin-dot) { width: 16px; height: 16px; background: #36180f; }
  :global(.trip-pin-label) { position: absolute; top: 32px; left: 50%; transform: translateX(-50%); background: var(--surface); padding: 3px 6px; border-radius: 6px; max-width: 128px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 650; font-size: 11px; box-shadow: 0 1px 5px #0005; pointer-events: none; display: none; }
  :global(.trip-map-pin.selected .trip-pin-label), :global(.trip-map-pin.key-stop .trip-pin-label), :global(.show-route-labels .trip-pin-label) { display: block; }
  /* MapLibre owns marker-root transforms; roots must remain outside normal flow. */
  :global(.nearby-stop-marker) { position: absolute; top: 0; left: 0; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; }
  :global(button.nearby-stop-marker) { cursor: pointer; }
  :global(.nearby-stop-marker-dot), :global(.nearby-stop-marker-center) { position: absolute; border-radius: 50%; pointer-events: none; }
  :global(.nearby-stop-marker-dot) { width: 25px; height: 25px; border: 3px solid var(--surface); background: var(--text-secondary); box-shadow: 0 1px 4px color-mix(in srgb, var(--text) 28%, transparent); }
  :global(.nearby-stop-marker-center) { width: 7px; height: 7px; background: var(--surface); }
  :global(.nearby-stop-marker.selected .nearby-stop-marker-dot) { background: var(--accent); transform: scale(1.12); }
  :global(.nearby-stop-marker-icon .nearby-stop-marker-dot) { display: grid; place-items: center; border: 1px solid var(--border); border-radius: 7px; background: var(--surface-elevated); color: var(--text); font-size: 15px; font-weight: 850; }
  :global(.nearby-stop-marker-interchange .nearby-stop-marker-dot) { display: flex; justify-content: center; align-items: center; gap: 3px; width: 39px; }
  :global(.nearby-stop-marker-icon.selected .nearby-stop-marker-dot) { background: var(--accent); color: var(--text-on-accent); border-color: var(--surface); box-shadow: 0 0 0 2px var(--accent), 0 2px 6px var(--shadow-tint); }
  :global(.nearby-stop-marker-card) { display: flex; align-items: center; justify-content: flex-start; gap: 8px; width: max-content; min-width: 44px; height: auto; min-height: 40px; padding: 5px 11px 5px 6px; border: 1px solid color-mix(in srgb, var(--border) 78%, transparent); border-radius: 999px; background: var(--surface-elevated); color: var(--text); box-shadow: 0 3px 11px var(--shadow-tint); text-align: left; white-space: nowrap; }
  :global(.nearby-stop-marker-card .nearby-stop-marker-dot) { position: relative; display: grid; place-items: center; width: 25px; height: 25px; flex: 0 0 25px; border: 0; background: var(--surface-emphasis); color: var(--accent); box-shadow: none; font-family: 'Viola', sans-serif; font-size: 11px; font-weight: 700; }
  :global(.nearby-stop-marker-card.selected) { border-color: var(--accent); background: var(--accent); color: var(--text-on-accent); }
  :global(.nearby-stop-marker-card.selected .nearby-stop-marker-dot) { background: var(--surface); }
  :global(.nearby-stop-marker-copy) { display: grid; gap: 1px; min-width: 0; }
  :global(.nearby-stop-marker-name) { max-width: 132px; overflow: hidden; font-size: 11px; font-weight: 700; text-overflow: ellipsis; }
  :global(.nearby-stop-marker-copy small) { color: var(--text-secondary); font-size: 9px; line-height: 1.2; }
  :global(.nearby-stop-marker-card.selected .nearby-stop-marker-copy small) { color: color-mix(in srgb, var(--text-on-accent) 86%, transparent); }
  :global(.nearby-stop-marker.route-stop-marker) { width: 26px; height: 26px; }
  :global(.nearby-stop-marker.route-stop-marker .nearby-stop-marker-dot) { width: 13px; height: 13px; border-width: 2px; box-shadow: 0 1px 3px color-mix(in srgb, var(--text) 26%, transparent); }
  :global(.nearby-stop-marker:focus-visible) { outline: 3px solid var(--focus-ring, var(--accent)); outline-offset: 2px; }
  :global(.nearby-user-marker) { position: absolute; top: 0; left: 0; display: grid; place-items: center; width: 44px; height: 44px; pointer-events: none; }
  :global(.nearby-user-marker-dot) { width: 17px; height: 17px; border: 3px solid #fff; border-radius: 50%; background: #1677e8; box-shadow: 0 0 0 5px color-mix(in srgb, #1677e8 24%, transparent), 0 1px 4px color-mix(in srgb, #000 32%, transparent); }
  :global(.nearby-user-marker-label) { position: absolute; top: 36px; padding: 3px 6px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); box-shadow: 0 1px 3px color-mix(in srgb, var(--text) 18%, transparent); color: var(--text); font-size: 10px; font-weight: 750; line-height: 1; white-space: nowrap; }
  :global(.maplibregl-ctrl-attrib.maplibregl-compact:not(.maplibregl-compact-show)) { min-height: 24px; padding: 0 24px 0 0; margin: 6px !important; background-color: transparent; border-radius: 12px; }
  :global(.maplibregl-ctrl-attrib.maplibregl-compact:not(.maplibregl-compact-show)::before) { content: ''; position: absolute; top: 2px; right: 2px; width: 20px; height: 20px; border-radius: 50%; background: rgba(255, 255, 255, 0.92); pointer-events: none; }
  :global(.maplibregl-ctrl-attrib.maplibregl-compact:not(.maplibregl-compact-show) .maplibregl-ctrl-attrib-button) { width: 24px; height: 24px; border-radius: 12px; background-color: transparent; background-position: center; background-repeat: no-repeat; background-size: 18px 18px; z-index: 1; }
  :global(.maplibregl-ctrl-attrib) { font-size: 9px; }
</style>
