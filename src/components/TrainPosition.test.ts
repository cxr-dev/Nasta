import { render } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import TrainPosition from './TrainPosition.svelte';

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
