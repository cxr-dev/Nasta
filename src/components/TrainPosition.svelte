<script lang="ts">
  import type { PlatformAdvice, PlatformPosition } from '../types/journey';
  import { findVerifiedPlatformAdvice } from '../services/platformPosition';
  import { getLocale, getT } from '../stores/localeStore.svelte';

  // Ignore a legacy position from old rendering code or a cached journey.
  let { advice }: { advice?: PlatformAdvice; position?: PlatformPosition } = $props();
  const verified = $derived(findVerifiedPlatformAdvice(advice));
  const sv = $derived(getLocale() === 'sv');
  const t = $derived(getT());
  const sections = $derived([
    { position: 'back', label: t.journeyPlatformBack },
    { position: 'middle', label: t.journeyPlatformMiddle },
    { position: 'front', label: t.journeyPlatformFront },
  ]);
</script>

{#if verified}
  {@const headline = verified.position === 'front'
    ? (sv ? 'Stå längst fram' : 'Board at the front')
    : verified.position === 'back'
      ? (sv ? 'Stå längst bak' : 'Board at the rear')
      : (sv ? 'Stå i mitten' : 'Board in the middle')}
  <section class="advice" aria-label={headline}>
    <strong>{headline}</strong>
    <p>{verified.kind === 'exit' ? (sv ? 'Kortare väg till utgång' : 'Shorter walk to exit') : (sv ? 'Kortare väg vid byte till' : 'Shorter transfer to')} {verified.targetLabel}</p>
    <div class="direction">{sv ? 'Tågets färdriktning' : 'Direction of travel'} →</div>
    <div class="train" aria-hidden="true">
      {#each sections as section (section.position)}
        <span class:selected={verified.position === section.position}><i></i>{section.label}</span>
      {/each}
    </div>
    <a href={verified.sourceUrl} target="_blank" rel="noopener noreferrer">{sv ? 'Källa för vagnsrådet' : 'Carriage advice source'}</a>
  </section>
{/if}

<style>
  .advice { display: grid; gap: .45rem; color: var(--text); background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius, .8rem); padding: .8rem; }
  p { margin: 0; color: var(--text-muted); }
  .direction { text-align: right; font-size: .75rem; }
  .train { display: grid; grid-template-columns: repeat(3, 1fr); gap: .35rem; }
  .train span { text-align: center; display: grid; gap: .25rem; font-size: .75rem; }
  .train i { height: 1.4rem; border-radius: .4rem; border: 1px solid var(--border); background: var(--accent-subtle); }
  .train .selected { color: var(--accent); font-weight: 700; }
  .selected i { background: var(--accent); border-color: var(--accent); }
  a { color: var(--text-muted); font-size: .75rem; }
</style>
