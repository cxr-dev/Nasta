<script lang="ts">
  import { onMount, tick, type Snippet } from 'svelte';
  import { createHistoryView } from '../lib/historyView';

  let { label, enabled, fullscreen = $bindable(false), content }: {
    label: string;
    enabled: boolean;
    fullscreen?: boolean;
    content: Snippet<[{ fullscreen: boolean; open: () => void; close: () => void }]>;
  } = $props();

  let dialog: HTMLDialogElement;
  let historyView: ReturnType<typeof createHistoryView> | null = null;
  let modalPending = false;

  async function enter() {
    if (!enabled || fullscreen) return;
    fullscreen = true;
    modalPending = true;
    await tick();
    if (!fullscreen || !dialog.isConnected) return;
    // The top layer escapes the animated deck without moving the map in the DOM.
    dialog.close?.();
    if (typeof dialog.showModal === 'function') {
      dialog.removeAttribute('open');
      dialog.showModal();
    }
    modalPending = false;
    dialog.querySelector<HTMLElement>('[data-map-close]')?.focus({ preventScroll: true });
  }

  async function exit() {
    if (!fullscreen) return;
    const restoreFocus = dialog.contains(document.activeElement);
    fullscreen = false;
    modalPending = false;
    dialog.close?.();
    if (dialog.isConnected) dialog.setAttribute('open', '');
    await tick();
    if (restoreFocus && enabled && !fullscreen) {
      dialog.querySelector<HTMLElement>('[data-map-expand]')?.focus({ preventScroll: true });
    }
  }

  function open() {
    if (!enabled || fullscreen || modalPending) return;
    historyView?.enter();
    void enter();
  }

  function close() { historyView?.back(); }

  onMount(() => {
    dialog.setAttribute('open', '');
    historyView = createHistoryView('nearby-map', {
      onEnter: () => { if (enabled) void enter(); else historyView?.back(); },
      onExit: () => void exit(),
    });
    return () => {
      historyView?.destroy();
      dialog.close?.();
    };
  });

  $effect(() => { if (!enabled && fullscreen) close(); });

  function onKeydown(event: KeyboardEvent) {
    if (!fullscreen) return;
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="map-viewport"
  class:fullscreen
  role={fullscreen ? 'dialog' : 'group'}
  aria-label={fullscreen ? label : undefined}
  onkeydown={onKeydown}
  oncancel={(event) => { event.preventDefault(); close(); }}
  ontouchstart={(event) => { if (fullscreen) event.stopPropagation(); }}
  ontouchmove={(event) => { if (fullscreen) event.stopPropagation(); }}
  ontouchend={(event) => { if (fullscreen) event.stopPropagation(); }}
>
  {@render content({ fullscreen, open, close })}
</dialog>

<style>
  .map-viewport { position: relative; inset: auto; margin: 0; padding: 0; width: 100%; max-width: none; max-height: none; flex: 0 0 auto; border: 0; overflow: hidden; color: var(--text); background: var(--surface-emphasis); }
  .map-viewport.fullscreen { position: fixed; inset: 0; width: 100%; height: 100%; height: 100dvh; overscroll-behavior: contain; }
  .map-viewport::backdrop { background: var(--surface-emphasis); }
</style>
