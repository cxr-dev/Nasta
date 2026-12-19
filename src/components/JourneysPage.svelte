<script lang="ts">
  import { tick } from 'svelte';
  import { getLocale, getT } from '../stores/localeStore.svelte';
  import { getSettings } from '../stores/settingsStore.svelte';
  import type { Page, Segment } from '../types/page';
  import type { ActiveJourneySnapshot, JourneyMeta, Journey } from '../types/journey';
  import type { SavedJourneyAction } from '../lib/savedJourneyLifecycle';
  import { buildJourneySteps, clearConfirmedJourneyProgress, journeyProgressKey, readConfirmedJourneyProgress, saveConfirmedJourneyProgress, type JourneyStep } from '../lib/journeySteps';
  import JourneySearch from './JourneySearch.svelte';
  import JourneyCard from './JourneyCard.svelte';
  import SavedCardActionsSheet from './SavedCardActionsSheet.svelte';
  import type { SavedCardActionId } from '../lib/savedCardActions';
  import TrainPosition from './TrainPosition.svelte';
  import TransportIcon from './TransportIcon.svelte';
  import SurfaceControl from './SurfaceControl.svelte';

  interface Props {
    pages: Page[];
    focusedJourneyId?: string | null;
    onSearch: () => void;
    onSaveJourney?: (journey: Journey) => boolean | void;
    onAction: (pageId: string, segmentId: string, action: SavedJourneyAction) => void;
    onEdit?: (pageId: string, segment: Segment) => void;
    onSavedCardAction?: (pageId: string, segment: Segment, action: SavedCardActionId) => void;
    onMove?: (pageId: string, segment: Segment, toPageId: string) => void;
    onShare?: (segment: Segment) => void;
  }

  type Entry = { pageId: string; pageName: string; segment: Segment; meta: JourneyMeta; key: string };

  let { pages, focusedJourneyId = null, onSearch, onSaveJourney, onAction, onEdit, onSavedCardAction, onMove, onShare }: Props = $props();
  const t = $derived(getT());
  const sv = $derived(getLocale() === 'sv');
  const viola = $derived(getSettings().design === 'viola');
  const entries = $derived(pages.flatMap(page => page.segments.flatMap((segment): Entry[] => segment.journeyMeta
    ? [{ pageId: page.id, pageName: page.name, segment, meta: segment.journeyMeta, key: journeyProgressKey(segment.id) }]
    : [])));
  const active = $derived(entries.filter(entry => entry.meta.status === 'active'));
  const saved = $derived(entries.filter(entry => entry.meta.status !== 'active'));
  let selectedKey = $state<string | null>(null);
  const selected = $derived(entries.find(entry => entry.key === selectedKey) ?? null);
  const plan = $derived(selected?.meta.status === 'active' ? selected.meta.activeSnapshot : undefined);
  const steps = $derived(plan ? buildJourneySteps(plan) : []);
  let stepIndex = $state(0);
  let title = $state<HTMLElement>();
  let lastTrigger: HTMLElement | null = null;
  let handledFocus: string | null = null;
  let clock = $state(Date.now());
  let overviewOpen = $state(false);
  let actionKey = $state<string | null>(null);
  const actionEntry = $derived(entries.find(entry => entry.key === actionKey) ?? null);
  let actionTrigger = $state<HTMLElement | null>(null);
  const canManage = $derived(Boolean(onSavedCardAction && onMove && onShare));
  const moreLabel = $derived(t.moreActions ?? (sv ? 'Fler åtgärder' : 'More actions'));

  function showActions(entry: Entry, trigger: HTMLElement) {
    actionKey = entry.key;
    actionTrigger = trigger;
  }

  function handleCardAction(action: SavedCardActionId) {
    if (!actionEntry) return;
    if (action === 'share') onShare?.(actionEntry.segment);
    else onSavedCardAction?.(actionEntry.pageId, actionEntry.segment, action);
  }

  function closeActions() {
    const trigger = actionTrigger;
    actionKey = null;
    actionTrigger = null;
    void tick().then(() => trigger?.isConnected && trigger.focus({ preventScroll: true }));
  }


  $effect(() => {
    const timer = window.setInterval(() => { clock = Date.now(); }, 15_000);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    const target = focusedJourneyId;
    if (!target) { handledFocus = null; return; }
    if (target === handledFocus) return;
    const entry = entries.find(candidate => candidate.segment.id === target);
    if (!entry) return;
    handledFocus = target;
    open(entry);
  });

  $effect(() => {
    const current = plan;
    const key = selected?.key;
    if (!current || !key) { stepIndex = 0; return; }
    stepIndex = readConfirmedJourneyProgress(localStorage, key, current, steps.length);
  });

  const step = $derived(steps[stepIndex]);
  const next = $derived(steps[stepIndex + 1]);

  function open(entry: Entry, trigger?: HTMLElement) {
    lastTrigger = trigger ?? null;
    selectedKey = entry.key;
    overviewOpen = false;
    void tick().then(() => title?.focus({ preventScroll: true }));
  }

  function goBack() {
    selectedKey = null;
    overviewOpen = false;
    void tick().then(() => lastTrigger?.focus({ preventScroll: true }));
  }

  function confirm(currentPlan: ActiveJourneySnapshot, entry: Entry) {
    const nextIndex = Math.min(stepIndex + 1, steps.length);
    stepIndex = nextIndex;
    saveConfirmedJourneyProgress(localStorage, entry.key, currentPlan, nextIndex);
  }

  function undo(currentPlan: ActiveJourneySnapshot, entry: Entry) {
    const previousIndex = Math.max(0, stepIndex - 1);
    stepIndex = previousIndex;
    saveConfirmedJourneyProgress(localStorage, entry.key, currentPlan, previousIndex);
  }

  function finish(entry: Entry, action: 'complete' | 'cancel') {
    clearConfirmedJourneyProgress(localStorage, entry.key);
    onAction(entry.pageId, entry.segment.id, action);
    goBack();
  }

  function time(ms?: number): string {
    return ms && Number.isFinite(ms) ? new Intl.DateTimeFormat(sv ? 'sv-SE' : 'en-GB', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Stockholm',
    }).format(ms) : '–';
  }

  function scheduledTime(current: JourneyStep): number | undefined {
    if (current.kind === 'board') return current.leg.departureTime;
    if (current.kind === 'alight') return current.leg.arrivalTime;
  }

  function actionLabel(current: JourneyStep): string {
    if (current.kind === 'final-walk') {
      const stop = current.connection.destName ?? selected?.meta.destLabel ?? '';
      return sv ? `Gå till ${stop}` : `Walk to ${stop}`;
    }
    const { leg } = current;
    switch (current.kind) {
      case 'approach': return sv ? `Gå till ${leg.originName}` : `Go to ${leg.originName}`;
      case 'transfer': return sv ? `Byt vid ${leg.originName}` : `Change at ${leg.originName}`;
      case 'board': return sv ? `Kliv på vid ${leg.originName}` : `Board at ${leg.originName}`;
      case 'alight': return sv ? `Kliv av vid ${leg.destName}` : `Get off at ${leg.destName}`;
    }
  }

  function confirmationLabel(current: JourneyStep): string {
    switch (current.kind) {
      case 'board': return sv ? 'Jag är ombord' : 'I’m on board';
      case 'alight': return sv ? 'Jag har klivit av' : 'I’m off the vehicle';
      case 'final-walk': return sv ? 'Jag är framme' : 'I’ve arrived';
      default: return sv ? 'Jag är vid hållplatsen' : 'I’m at the stop';
    }
  }
</script>

<section class="journeys-page" class:viola aria-label={t.journeysSection} data-testid="journeys-page">
  {#snippet row(entry: Entry)}
    <div class="journey-row-wrap">
      <button class="journey-row" type="button" onclick={event => open(entry, event.currentTarget)}>
        <span class="mode" aria-hidden="true">
          <TransportIcon type={entry.meta.legs[0]?.transportType ?? entry.segment.transportType} size={19} />
        </span>
        <span class="row-copy">
          <strong>{entry.meta.originLabel} → {entry.meta.destLabel}</strong>
          <span>{entry.pageName}{entry.meta.legs.length > 0 ? ` · ${entry.meta.totalDurationMin} min` : ''}</span>
        </span>
        {#if !canManage}<span class="chevron" aria-hidden="true">›</span>{/if}
      </button>
      {#if canManage}
        <button type="button" class="more" aria-label={`${moreLabel}: ${entry.meta.destLabel}`} onclick={event => showActions(entry, event.currentTarget)}>⋯</button>
      {/if}
    </div>
  {/snippet}

  {#if selected}
    <header class="header detail-header">
      <SurfaceControl kind="back" label={t.back} onclick={goBack} />
      <div>
        <p class="eyebrow">{plan ? t.journeyActive : t.violaSavedJourneys}</p>
        <h1 tabindex="-1" bind:this={title}>{sv ? 'Till' : 'To'} {selected.meta.destLabel}</h1>
        <p class="subtitle">{sv ? 'Från' : 'From'} {selected.meta.originLabel}{#if plan?.plannedArrivalTime} · {sv ? 'Planerad ankomst' : 'Planned arrival'} {time(plan.plannedArrivalTime)}{/if}</p>
      </div>
      {#if canManage}
        <button type="button" class="more detail-more" aria-label={moreLabel} onclick={event => showActions(selected!, event.currentTarget)}>⋯</button>
      {/if}
    </header>
    {#if plan && step}
      <div class="next-ticket" data-testid="journey-next-step">
        {#if 'leg' in step}
          <span class="mode" aria-hidden="true"><TransportIcon type={step.leg.transportType} size={19} />{step.leg.line}</span>
        {/if}
        <div class="ticket-copy">
          <span class="eyebrow">{t.journeyNextStep}</span>
          <h2>{actionLabel(step)}</h2>
          {#if 'leg' in step && step.kind !== 'alight' && step.leg.directionName}<p>{t.violaTowards} {step.leg.directionName}</p>{/if}
          {#if 'connection' in step && step.connection}
            {@const duration = step.connection.walkDurationMin ?? (step.connection.kind === 'walk' ? step.connection.durationMin : undefined)}
            {#if duration != null && duration > 0}<p>{sv ? 'Gångtid' : 'Walking time'} · {duration} min</p>{/if}
          {/if}
        </div>
        {#if scheduledTime(step)}
          <div class="time"><small>{sv ? 'Enligt plan' : 'Planned'}</small><strong>{time(scheduledTime(step))}</strong></div>
        {/if}
      </div>
      {#if step.kind === 'board'}
        <TrainPosition advice={step.leg.platformAdvice} exitChoices={step.leg.platformExitChoices} />
        {#if step.leg.departureTime <= clock}
          <p class="info">{sv ? 'Den planerade avgångstiden har passerat. Kontrollera avgången innan du kliver på.' : 'The planned departure time has passed. Check the departure before boarding.'}</p>
        {/if}
      {/if}
      <button class="action primary" type="button" onclick={() => confirm(plan!, selected!)}>{confirmationLabel(step)}</button>
      {#if next}
        <div class="following"><span class="eyebrow">{sv ? 'Därefter' : 'Then'}</span><strong>{actionLabel(next)}</strong></div>
      {/if}
    {:else if plan && steps.length > 0}
      <p class="info" role="status">{sv ? 'Alla steg är bekräftade.' : 'All steps confirmed.'}</p>
      <button class="action primary" type="button" onclick={() => finish(selected!, 'complete')}>{t.journeyComplete}</button>
    {:else if selected.meta.status === 'active'}
      <p class="info" role="status">{sv ? 'Resplanen för den pågående resan saknas.' : 'The plan for this active journey is missing.'}</p>
    {:else}
      <div class="planned-summary">
        <span>{sv ? 'Planerad restid' : 'Planned travel time'} · {selected.meta.totalDurationMin} min</span>
        <strong>{time(selected.meta.departureTime ?? selected.meta.legs[0]?.departureTime)} – {time(selected.meta.arrivalTime ?? selected.meta.legs.at(-1)?.arrivalTime)}</strong>
      </div>
      {#if selected.meta.lastMissedJourney && selected.meta.lastMissedAt && clock - selected.meta.lastMissedAt < 120_000}
        <button class="action" type="button" onclick={() => onAction(selected!.pageId, selected!.segment.id, 'start-missed')}>{t.journeyStartMissed}</button>
      {/if}
      <button class="action primary" type="button" onclick={() => onAction(selected!.pageId, selected!.segment.id, 'start')}>
        {t.journeyStart}
      </button>
      {#if (selected.meta.departureTime ?? selected.meta.legs[0]?.departureTime ?? 0) <= clock}
        <p class="info">{sv ? 'Den här turen har passerat. Starta för att uppdatera resförslaget.' : 'This trip has passed. Start to refresh the suggested journey.'}</p>
      {/if}
    {/if}

    <details class="overview" bind:open={overviewOpen}>
      <summary>{sv ? 'Hela resan' : 'Full journey'}</summary>
      {#if overviewOpen}
        <JourneyCard journeyMeta={selected.meta} segmentId={selected.segment.id} isExpanded now={clock} reviewOnly />
      {/if}
    </details>
    <div class="secondary-actions">
      {#if selected.meta.status === 'active'}
        {#if plan && stepIndex > 0}<button type="button" class="action quiet" onclick={() => undo(plan!, selected!)}>{sv ? 'Ångra senaste steg' : 'Undo last step'}</button>{/if}
        <button type="button" class="action quiet" onclick={() => finish(selected!, 'cancel')}>{t.journeyCancel}</button>
      {:else if onEdit && !canManage}
        <button type="button" class="action quiet" onclick={() => onEdit?.(selected!.pageId, selected!.segment)}>{sv ? 'Ändra resan' : 'Edit journey'}</button>
      {/if}
    </div>
  {:else}
    <header class="header">
      <p class="eyebrow">{sv ? 'Planera och fortsätt' : 'Plan and resume'}</p>
      <h1 tabindex="-1" bind:this={title}>{t.journeysSection}</h1>
      <p class="subtitle">{sv ? 'Sök en ny resa eller fortsätt där du var.' : 'Search for a new trip or pick up where you left off.'}</p>
    </header>
    {#if onSaveJourney}
      <JourneySearch inline instanceId="journeys-planner" onSelect={onSaveJourney} />
    {:else}
      <button class="action primary search" type="button" onclick={onSearch}>{sv ? 'Sök resa' : 'Search journey'}</button>
    {/if}
    {#if active.length > 0}
      <h2 class="section-title">{t.journeyActive}</h2>
      <div class="rows">{#each active as entry (entry.key)}{@render row(entry)}{/each}</div>
    {/if}
    <h2 class="section-title">{t.violaSavedJourneys}</h2>
    {#if saved.length > 0}
      <div class="rows">{#each saved as entry (entry.key)}{@render row(entry)}{/each}</div>
    {:else}
      <p class="info">{sv ? 'När du sparar en resa hittar du den här, oavsett vilken sida den ligger på.' : 'When you save a journey it appears here, whichever page it’s on.'}</p>
    {/if}
  {/if}
</section>

{#if canManage}
  <SavedCardActionsSheet
    isOpen={Boolean(actionEntry)}
    segment={actionEntry?.segment ?? null}
    {pages}
    currentPageId={actionEntry?.pageId ?? null}
    trigger={actionTrigger}
    onClose={closeActions}
    onAction={handleCardAction}
    onMove={(target) => actionEntry && onMove?.(actionEntry.pageId, actionEntry.segment, target)}
  />
{/if}

<style>
  .journeys-page { color: var(--text); inline-size: min(100%, 44rem); margin-inline: auto; padding: 1.15rem clamp(1rem, 4vw, 1.5rem) 2rem; }
  .header { margin-block-end: 1.15rem; }
  .detail-header { display: flex; align-items: flex-start; gap: .75rem; }
  .header h1 { font-size: clamp(1.7rem, 7vw, 2.45rem); line-height: 1.08; letter-spacing: -.035em; margin: .25rem 0; text-wrap: balance; overflow-wrap: anywhere; }
  .viola .header h1 { font-family: var(--font-display, inherit); }
  .subtitle, .info { color: var(--text-secondary); font-size: .9rem; margin: .35rem 0 0; }
  .eyebrow { color: var(--text-secondary); font-weight: 700; font-size: .72rem; letter-spacing: .075em; text-transform: uppercase; margin: 0; }
  .section-title { margin: 1.4rem 0 .55rem; font-size: 1.13rem; }
  .rows, .overview, .following, .planned-summary { border: 1px solid var(--border); background: var(--surface); border-radius: var(--radius-md); overflow: clip; }
  .journey-row-wrap { display: flex; align-items: center; }
  .journey-row-wrap + .journey-row-wrap { border-top: 1px solid var(--border); }
  .journey-row { flex: 1; min-inline-size: 0; display: flex; align-items: center; gap: .75rem; padding: .8rem; min-block-size: 3.7rem; border: 0; background: transparent; color: var(--text); text-align: start; font: inherit; cursor: pointer; }
  .more { min-inline-size: 44px; min-block-size: 44px; margin-inline-end: .4rem; border: 0; border-radius: var(--radius-sm); color: var(--text); background: transparent; font: 700 1.3rem/1 system-ui; cursor: pointer; }
  .detail-more { margin-inline-start: auto; margin-inline-end: 0; }
  .mode { display: grid; place-items: center; gap: .1rem; min-inline-size: 2.55rem; padding: .38rem; font-weight: 700; border-radius: var(--radius-sm); background: var(--accent-subtle); color: var(--text); }
  .row-copy { flex: 1; min-inline-size: 0; display: grid; gap: .2rem; overflow-wrap: anywhere; }
  .row-copy span { color: var(--text-secondary); font-size: .8rem; }
  .chevron { color: var(--text-secondary); font-size: 1.45rem; line-height: 1; }
  .next-ticket { padding: .85rem; display: flex; align-items: center; gap: .65rem; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--departure-ticket); color: var(--departure-ticket-text); }
  .next-ticket .eyebrow { color: inherit; }
  .next-ticket .mode { background: var(--bg); color: var(--text); }
  .ticket-copy { flex: 1; min-inline-size: 0; overflow-wrap: anywhere; }
  .ticket-copy h2 { font-size: clamp(1rem, 4.6vw, 1.3rem); margin: .2rem 0; }
  .ticket-copy p { margin: .15rem 0; font-size: .83rem; }
  .time { display: grid; text-align: end; gap: .25rem; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .time small { font-size: .69rem; }
  .time strong { font-size: 1.2rem; }
  .following, .planned-summary { display: grid; gap: .25rem; margin-block-start: .65rem; padding: .75rem; }
  .planned-summary span { color: var(--text-secondary); font-size: .82rem; }
  .action { width: 100%; padding: .6rem .8rem; min-height: 44px; margin-block-start: .65rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-weight: 650; cursor: pointer; }
  .action.primary { border-color: var(--accent); background: var(--accent-primary, var(--accent)); color: var(--text-on-accent, var(--bg)); }
  .action.search { margin-block-start: 0; }
  .action.quiet { background: transparent; border-color: transparent; color: var(--text-secondary); }
  .overview { margin-block-start: 1.1rem; }
  .overview summary { min-height: 44px; padding: .7rem .85rem; cursor: pointer; font-weight: 650; }
  .secondary-actions { display: flex; gap: .4rem; }
  :is(button, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (max-width: 334px) { .next-ticket { flex-wrap: wrap; } .time { text-align: start; } }
</style>
