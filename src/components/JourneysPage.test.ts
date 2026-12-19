import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { setLocale } from '../stores/localeStore.svelte';
import type { JourneyLeg, JourneyMeta, ActiveJourneySnapshot } from '../types/journey';
import type { Page, Segment } from '../types/page';
import JourneysPage from './JourneysPage.svelte';

afterEach(() => {
  cleanup();
  localStorage.clear();
  setLocale('en');
});

const now = 1_700_000_000_000;

function fixture(snapshotId = now) {
  const legs: JourneyLeg[] = [
    { originName: 'Gärdet', destName: 'T-Centralen', transportType: 'metro', line: '13', lineName: '13',
      directionCode: 1, directionName: 'Norsborg', departureTime: now + 60_000, arrivalTime: now + 240_000,
      durationMin: 3, platformPosition: 'back' } as JourneyLeg,
    { originName: 'T-Centralen', destName: 'Slussen', transportType: 'metro', line: '17', lineName: '17',
      directionCode: 2, directionName: 'Skarpnäck', departureTime: now + 360_000, arrivalTime: now + 540_000,
      durationMin: 3, platformPosition: 'front' } as JourneyLeg,
  ];
  const plan: ActiveJourneySnapshot = { journeyId: 'trip', selectedAt: snapshotId, plannedDepartureTime: now,
    plannedArrivalTime: now + 600_000, legs, connections: [
      { beforeLegIndex: 0, kind: 'walk', durationMin: 1 },
      { beforeLegIndex: 1, kind: 'transfer', durationMin: 2 },
      { beforeLegIndex: 2, kind: 'walk', durationMin: 1, destName: 'Gamla Stan' },
    ] };
  const meta: JourneyMeta = {
    journeyId: 'trip', originLabel: 'Home', destLabel: 'Gamla Stan', legs, totalDurationMin: 10, transfers: 1,
    status: 'active', query: { origin: 'Home', destination: 'Gamla Stan' }, updatedAt: snapshotId, activeSnapshot: plan,
  };
  const segment: Segment = {
    id: 'my-trip', fromStop: { id: 'g', siteId: 'g', name: 'Gärdet' }, toStop: { id: 's', siteId: 's', name: 'Slussen' },
    line: '13', lineName: '13', direction: { code: 1, destination: 'Norsborg', stopPointId: '' },
    transportType: 'metro', journeyMeta: meta,
  };
  return { meta, segment, plan };
}

describe('JourneysPage', () => {
  it('lets users search and find saved trips from all pages', async () => {
    setLocale('sv');
    const { meta, segment } = fixture();
    segment.journeyMeta = { ...meta, status: 'planned' };
    const pages: Page[] = [{ id: 'home', name: 'Mina avgångar', segments: [] }, { id: 'work', name: 'Jobb', segments: [segment] }];
    const onSearch = vi.fn(), onAction = vi.fn();
    render(JourneysPage, { props: { pages, onSearch, onAction } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sök resa' }));
    expect(onSearch).toHaveBeenCalledOnce();
    await fireEvent.click(screen.getByRole('button', { name: /Home → Gamla Stan.*Jobb/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Starta resa' }));
    expect(onAction).toHaveBeenCalledWith('work', 'my-trip', 'start');
  });

  it('shows itinerary in one tap and never assumes that time means boarding', async () => {
    setLocale('sv');
    const { segment } = fixture();
    const pages: Page[] = [{ id: 'home', name: 'Hem', segments: [segment] }];
    const onAction = vi.fn();
    render(JourneysPage, { props: { pages, focusedJourneyId: 'my-trip', onSearch: vi.fn(), onAction } });
    const step = screen.getByTestId('journey-next-step');
    expect(within(step).getByRole('heading', { name: 'Gå till Gärdet' })).toBeVisible();

    const details = screen.getByText('Hela resan').closest('details')!;
    details.open = true;
    await fireEvent(details, new Event('toggle'));
    expect(screen.getByTestId('journey-route-overview')).toBeVisible();
    expect(document.querySelector('.leg-row[aria-current]')).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: 'Jag är vid hållplatsen' }));
    expect(within(step).getByRole('heading', { name: 'Kliv på vid Gärdet' })).toBeVisible();
    expect(screen.getByText(/planerade avgångstiden har passerat/)).toBeVisible();
    expect(onAction).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Jag är ombord' }));
    expect(within(step).getByRole('heading', { name: 'Kliv av vid T-Centralen' })).toBeVisible();
    await fireEvent.click(screen.getByRole('button', { name: 'Jag har klivit av' }));
    expect(within(step).getByRole('heading', { name: 'Byt vid T-Centralen' })).toBeVisible();
    await fireEvent.click(screen.getByRole('button', { name: 'Ångra senaste steg' }));
    expect(within(step).getByRole('heading', { name: 'Kliv av vid T-Centralen' })).toBeVisible();
  });

  it('resumes confirmed progress only for the same saved itinerary', async () => {
    setLocale('en');
    const { segment } = fixture();
    const pages = [{ id: 'work', name: 'Work', segments: [segment] }];
    const props = { focusedJourneyId: 'my-trip', onSearch: vi.fn(), onAction: vi.fn() };
    const first = render(JourneysPage, { props: { ...props, pages } });
    await fireEvent.click(screen.getByRole('button', { name: 'I’m at the stop' }));
    first.unmount();
    const second = render(JourneysPage, { props: { ...props, pages } });
    expect(screen.getByRole('heading', { name: 'Board at Gärdet' })).toBeVisible();
    second.unmount();
    const newPlan = fixture(now + 1);
    render(JourneysPage, { props: { ...props, pages: [{ ...pages[0], segments: [newPlan.segment] }] } });
    expect(screen.getByRole('heading', { name: 'Go to Gärdet' })).toBeVisible();
  });
});
