import type { TransportType } from './page';

export interface DepartureTrigger {
  element: HTMLButtonElement;
  pointer: boolean;
}

export function departureTrigger(event: MouseEvent & { currentTarget: HTMLButtonElement }): DepartureTrigger {
  return { element: event.currentTarget, pointer: event.detail > 0 };
}

export interface DepartureDetail {
  origin: { id: string; name: string; coord: [number, number] | null };
  line: string;
  destination: string;
  directionCode: number;
  transportType: TransportType;
  clock: string;
  countdown?: string;
}
