import { fireEvent, render } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import TrainPosition from './TrainPosition.svelte';
import { setLocale } from '../stores/localeStore.svelte';
import { verifiedPlatformExitChoices } from '../services/platformPosition';

it('does not render a legacy carriage inference or an unreviewed saved context', () => {
  const { container } = render(TrainPosition, { props: {
    position: 'back',
    advice: {
      stationId: 'saved-station',
      platformId: 'saved-platform',
      line: '14',
      directionId: 'terminal',
      kind: 'exit',
      targetId: 'saved-exit',
    },
  } });
  expect(container.querySelector('section')).toBeNull();
});

it('shows the conditional Slussen tip only after the user picks the named exit', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-19'));
  try {
    setLocale('sv');
    const exitChoices = verifiedPlatformExitChoices({
      stationId: '9021001001011000',
      platformId: '9025001000002012',
      line: '13',
      directionId: '18002781',
      approachPlatformId: '9025001000002022',
    });
    const { getByText, getByRole, queryByText } = render(TrainPosition, { props: { exitChoices } });
    expect(queryByText('Stå längst fram')).toBeNull();
    await fireEvent.click(getByText('Vilken utgång vid Slussen?'));
    expect(queryByText('Stå längst fram')).toBeNull();
    await fireEvent.click(getByRole('button', { name: 'Götgatan/Hökens gata' }));
    expect(getByText('Stå längst fram')).toBeTruthy();
    expect(getByText('Om du ska ut mot Götgatan/Hökens gata')).toBeTruthy();
    expect(getByRole('link', { name: 'Källa för färdriktningen' })).toBeTruthy();
    await fireEvent.click(getByRole('button', { name: 'Götgatan/Hökens gata' }));
    expect(queryByText('Stå längst fram')).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
