<script lang="ts">
  import stationPhoto from '../assets/radhuset.webp';
  import { editPencil, mapIcon, settingsGear, slLogo } from '../icons/departureIcons';
  import { getT } from '../stores/localeStore.svelte';
  import { openSlTickets } from '../lib/openSlTickets';

  let { title, titleId, backLabel, onBack, onNetworkMap, onOpenSettings, onEditToggle, viola = false, mapList = false }: {
    title: string;
    titleId?: string;
    backLabel: string;
    onBack: () => void;
    onNetworkMap: () => void;
    onOpenSettings?: () => void;
    onEditToggle?: () => void;
    viola?: boolean;
    mapList?: boolean;
  } = $props();

  let t = $derived(getT());
</script>

<header class="nearby-topbar" class:viola class:map-list={mapList} class:editor={titleId !== undefined} style:--station-photo={viola ? `url("${stationPhoto}")` : undefined}>
  <button type="button" class="icon-button" data-surface-control onclick={onBack} aria-label={backLabel}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <div class="topbar-copy"><h1 id={titleId}>{title}</h1></div>
  {#if viola}
    <a class="photo-credit" href="https://commons.wikimedia.org/wiki/File:R%C3%A5dhuset_metro_station_in_August_2019.jpg" target="_blank" rel="noopener">Foto: Frank Schulenburg / CC BY-SA 4.0</a>
  {/if}
  <div class="header-actions">
    <button type="button" class="header-icon-btn sl-ticket-btn" onclick={() => openSlTickets()} aria-label={t.openTickets}>
      <svg class="sl-logo" viewBox="0 0 470.42 372.62" fill="none" aria-hidden="true">{@html slLogo}</svg>
    </button>
    <button type="button" class="header-icon-btn" onclick={onNetworkMap} aria-label={t.networkMap ?? t.mapViewerLabel}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html mapIcon}</svg>
    </button>
    {#if onEditToggle}
      <button type="button" class="header-icon-btn" onclick={onEditToggle} aria-label={t.managePages ?? 'Manage pages'}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html editPencil}</svg>
      </button>
    {/if}
    {#if onOpenSettings}
      <button type="button" class="header-icon-btn" onclick={onOpenSettings} aria-label={t.settings}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{@html settingsGear}</svg>
      </button>
    {/if}
  </div>
</header>

<style>
  .nearby-topbar { display: flex; align-items: center; gap: 12px; flex: 0 0 auto; padding: calc(12px + env(safe-area-inset-top)) 16px 12px; border-bottom: 1px solid var(--border); background: var(--bg); }
  .icon-button { display: grid; place-items: center; width: 44px; height: 44px; flex: 0 0 44px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); }
  .icon-button svg { width: 21px; height: 21px; }
  .topbar-copy { min-width: 0; flex: 1; }
  .topbar-copy h1 { margin: 0; overflow: hidden; font-size: 22px; font-weight: 750; letter-spacing: -.02em; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
  .header-actions { display: flex; align-items: center; gap: 0; flex: 0 0 auto; }
  .header-icon-btn { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-right: -4px; border: 0; border-radius: 50%; background: transparent; color: var(--text); cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background .15s, transform .12s ease; }
  .header-icon-btn:hover { background: var(--accent-subtle); }
  .header-icon-btn:active { transform: scale(.965); opacity: .9; }
  .header-icon-btn svg { width: 24px; height: 24px; }
  .header-icon-btn .sl-logo { width: 30.5px; height: 24px; }
  .sl-ticket-btn { display: none; }
  @media (max-width: 767px) { .sl-ticket-btn { display: flex; } }
  .icon-button:active { background: var(--surface-hover); }
  .nearby-topbar.viola { font-family: 'Viola', sans-serif; position: relative; display: flex; align-items: flex-start; gap: 12px; flex: 0 0 auto; min-height: 150px; padding: calc(18px + env(safe-area-inset-top)) 16px 16px; overflow: hidden; background: #554033 var(--station-photo) center 48% / cover no-repeat; color: #fff8ee; }
  .nearby-topbar.viola::before { position: absolute; inset: 0; content: ''; background: linear-gradient(90deg, rgba(28,20,15,.68), rgba(28,20,15,.08)), linear-gradient(0deg, rgba(28,20,15,.42), transparent 75%); }
  .nearby-topbar.viola > * { position: relative; z-index: 1; }
  .viola .icon-button { display: grid; place-items: center; width: 44px; height: 44px; flex: 0 0 44px; border: 1px solid rgba(255,248,238,.28); border-radius: 14px; background: #30271F; color: #fff8ee; }
  .viola .photo-credit { position: absolute; left: 72px; bottom: 8px; color: rgba(255,248,238,.82); font-size: 9px; text-decoration: underline; text-underline-offset: 2px; }
  .viola .topbar-copy h1 { margin: 0; overflow: hidden; color: #fff8ee; font-size: 23px; font-weight: 750; letter-spacing: -.02em; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
  .viola.editor .topbar-copy h1 { white-space: normal; }
  .viola .header-actions { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
  .viola .header-icon-btn { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; flex: 0 0 40px; margin: 0; border: 1px solid rgba(255,248,238,.25); border-radius: 50%; background: #30271F; color: #fff8ee; cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background .15s, transform .12s ease; }
  @media (max-width: 360px) { .nearby-topbar.viola { flex-wrap: wrap; gap: 8px; }.viola .topbar-copy { order: 3; flex: 0 0 calc(100% - 56px); margin-left: 56px; }.viola .header-actions { order: 2; margin-left: auto; } }
  .nearby-topbar.viola.map-list { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: 44px auto; align-items: center; gap: 5px 8px; padding-top: calc(12px + env(safe-area-inset-top)); }
  .viola.map-list .icon-button { grid-area: 1 / 1; }
  .viola.map-list .topbar-copy { grid-area: 2 / 1; margin: 0; }
  .viola.map-list .header-actions { grid-area: 2 / 2; margin: 0; }
  .viola.map-list .photo-credit { left: 16px; }
</style>
