import type { TransportType } from './page';

export interface DepartureDetail {
  origin: { id: string; name: string; coord: [number, number] | null };
  line: string;
  destination: string;
  directionCode: number;
  transportType: TransportType;
  clock: string;
  countdown?: string;
}
