<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocale, getT } from '../stores/localeStore.svelte';
  import { releases, latestRelease, formatReleaseDate, type ReleaseChange } from '../lib/releases';
  import SurfaceControl from './SurfaceControl.svelte';
  import { infoCircle, clockIcon } from '../icons/departureIcons';

  let { mode, onClose }: { mode: 'latest' | 'history'; onClose: () => void } = $props();
  let t = $derived(getT());
  let locale = $derived(getLocale());
  let dialog: HTMLDialogElement;
  let history = $state(false);
  let visibleReleases = $derived(history || mode === 'history' ? releases : [latestRelease]);
  const icons: Record<ReleaseChange['icon'], string> = {
    news: infoCircle,
    phone: `<rect x="6.5" y="3" width="11" height="18" rx="2.5" stroke="currentColor" stroke-width="1.5"/><path d="M10 18h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    journey: clockIcon,
  };

  onMount(() => {
    dialog.showModal();
    dialog.querySelector<HTMLElement>('#release-notes-title')?.focus({ preventScroll: true });
    return () => { if (dialog.open) dialog.close(); };
  });

  function dismiss() {
    if (dialog.open) dialog.close();
    onClose();
  }
</script>

<!-- Native modal keeps the background inert, including the mobile dock. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<dialog bind:this={dialog} aria-labelledby="release-notes-title" class="release-dialog"
  onclick={(event) => { if (event.target === dialog) dismiss(); }}
  oncancel={(event) => { event.preventDefault(); dismiss(); }}>
  <section class="release-sheet" data-no-page-swipe>
    <div class="release-handle" aria-hidden="true"></div>
    <div class="release-header">
      <img class="release-mark" src={import.meta.env.BASE_URL + 'apple-touch-icon.png'} width="64" height="64" alt="" />
      <SurfaceControl kind="close" label={t.releaseClose} onclick={dismiss} />
    </div>
    <div class="release-scroll">
      <div class="release-intro">
        <p class="release-eyebrow">{t.releaseUpdated} <time datetime={latestRelease.date}>{formatReleaseDate(latestRelease.date, locale)}</time></p>
        <h2 id="release-notes-title" tabindex="-1">{history || mode === 'history' ? t.releaseHistory : t.releaseTitle}</h2>
        <p>{history || mode === 'history' ? t.releaseHistorySubtitle : latestRelease.headline[locale]}</p>
      </div>
      {#each visibleReleases as release (release.id)}
        <div class="release-entry">
          {#if history || mode === 'history'}
            <div class="release-entry-header"><h3>{release.headline[locale]}</h3><time datetime={release.date}>{formatReleaseDate(release.date, locale)}</time></div>
          {/if}
          <div class="release-changes">
            {#each release.changes as change (change.title.sv)}
              <div class="release-change">
                <span class="release-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none">{@html icons[change.icon]}</svg></span>
                <div><h4>{change.title[locale]}</h4><p>{change.description[locale]}</p></div>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
    <div class="release-actions">
      {#if !history && mode !== 'history'}
        <button class="history-button" type="button" onclick={() => { history = true; }}>{t.releaseHistory}</button>
      {/if}
      <button class="release-done" type="button" onclick={dismiss}>{t.releaseDone}</button>
    </div>
  </section>
</dialog>

<style>
  .release-dialog {
    margin: auto auto 0;
    padding: 0;
    width: min(100%, 540px);
    max-width: 100%;
    max-height: min(88dvh, 760px);
    border: none;
    border-radius: 24px 24px 0 0;
    background: var(--bg);
    color: var(--text);
    overflow: hidden;
    box-shadow: 0 20px 80px var(--shadow-tint);
  }
  .release-dialog::backdrop { background: rgba(0, 0, 0, .36); }
  .release-dialog[open] { animation: appear .22s cubic-bezier(.2,.8,.2,1); }
  /* Keep the native dialog fully within the viewport throughout its entrance. */
  @keyframes appear { from { opacity: 0; } to { opacity: 1; } }
  .release-sheet { display: flex; flex-direction: column; height: auto; max-height: min(88dvh, 760px); }
  .release-handle { width: 36px; height: 4px; background: var(--border-strong); border-radius: 4px; margin: 10px auto 0; flex: none; }
  .release-header { display: flex; align-items: flex-start; justify-content: space-between; padding: 16px 22px 0; }
  .release-mark { width: 64px; height: 64px; border-radius: 17px; flex-shrink: 0; }
  .release-scroll { flex: 1; overflow-y: auto; min-height: 0; padding: 20px 22px 16px; overscroll-behavior: contain; }
  .release-intro { margin-bottom: 24px; }
  .release-eyebrow { font-size: 12px; font-weight: 600; color: var(--text-muted); letter-spacing: .025em; margin: 0 0 8px; }
  .release-intro h2 { font-size: clamp(28px, 7vw, 36px); font-weight: 780; letter-spacing: -.045em; margin: 0 0 7px; line-height: 1.1; }
  .release-intro h2:focus { outline: none; }
  .release-intro > p:last-child { font-size: 16px; margin: 0; color: var(--text-secondary); line-height: 1.4; }
  .release-changes { border-top: 1px solid var(--border-subtle); }
  .release-change { display: flex; align-items: flex-start; gap: 14px; padding: 18px 0; border-bottom: 1px solid var(--border-subtle); }
  .release-icon { width: 42px; height: 42px; display: grid; place-items: center; background: var(--accent-subtle); border-radius: 12px; color: var(--accent); flex-shrink: 0; }
  .release-icon svg { width: 23px; height: 23px; }
  .release-change h4 { font-size: 16px; font-weight: 750; line-height: 1.3; margin: 0 0 5px; }
  .release-change p { font-size: 14px; line-height: 1.45; color: var(--text-secondary); margin: 0; }
  .release-entry + .release-entry { margin-top: 26px; }
  .release-entry-header { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; margin-bottom: 13px; flex-wrap: wrap; }
  .release-entry-header h3 { font-size: 16px; margin: 0; }
  .release-entry-header time { font-size: 12px; color: var(--text-muted); }
  .release-actions { display: flex; flex-direction: column; padding: 6px 22px max(20px, calc(env(safe-area-inset-bottom, 0px) + 12px)); gap: 6px; background: var(--bg); flex: none; }
  .release-actions button { min-height: 48px; width: 100%; border-radius: 13px; font-size: 15px; font-weight: 650; cursor: pointer; touch-action: manipulation; }
  .history-button { background: transparent; color: var(--text-secondary); border: 0; }
  .release-done { background: var(--accent); color: var(--text-on-accent); border: 1px solid var(--accent); }
  .release-actions button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  @media (min-width: 768px) { .release-dialog { margin: auto; border-radius: 24px; } .release-handle { visibility: hidden; } }
  @media (prefers-reduced-motion: reduce) { .release-dialog[open] { animation: none; } }
</style>
