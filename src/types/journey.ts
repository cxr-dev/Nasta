import type { TransportType } from './page';

/** Front/middle/back position on a platform relative to train direction. */
export type PlatformPosition = 'front' | 'middle' | 'back';

/** Opaque IDs for one reviewed alighting context. No stop names or bearings. */
export interface PlatformAdviceContext {
  stationId: string;
  platformId: string;
  line: string;
  directionId: string;
  approachPlatformId?: string;
  kind: 'exit' | 'transfer';
  targetId: string;
}

/** Store only the matching context; presentation is revalidated against current evidence. */
export type PlatformAdvice = PlatformAdviceContext;


/** A single leg of a journey: one vehicle segment with boarding/alighting stops. */
export interface JourneyLeg {
  /** Origin stop name */
  originName: string;
  /** Origin stop siteId (if known) */
  originSiteId?: string;
  /** Origin coordinates [lat, lon] */
  originCoord?: [number, number];
  /** Destination stop name */
  destName: string;
  /** Destination stop siteId (if known) */
  destSiteId?: string;
  /** Destination coordinates [lat, lon] */
  destCoord?: [number, number];
  /** Transport type */
  transportType: TransportType;
  /** Line number/designator */
  line: string;
  /** Line display name */
  lineName: string;
  /** Direction code (SL direction) */
  directionCode: number;
  /** Direction destination name */
  directionName: string;
  /** Departure time (ms UTC) */
  departureTime: number;
  /** Arrival time (ms UTC) */
  arrivalTime: number;
  /** Duration in minutes */
  durationMin: number;
  /** Ordered intermediate stops when supplied by the planner. */
  stops?: string[];
  /** Deprecated field in saved trips. Never present it as advice. */
  platformPosition?: PlatformPosition;
  platformAdvice?: PlatformAdvice;
  /** Optional destinations to offer explicitly; never display their advice by default. */
  platformExitChoices?: PlatformAdvice[];
}

/** A walking or interchange interval placed before a transit leg. */
export interface JourneyConnection {
  /** 0 is access to the first leg; legs.length is egress after the last leg. */
  beforeLegIndex: number;
  kind: 'walk' | 'transfer';
  durationMin: number;
  walkDurationMin?: number;
  walkDistanceMeters?: number;
  originName?: string;
  destName?: string;
}

/** Full journey search result. */
export interface Journey {
  /** Unique ID for this journey option */
  id: string;
  /** User-provided origin label */
  originLabel: string;
  /** User-provided destination label */
  destLabel: string;
  /** Ordered legs of the journey */
  legs: JourneyLeg[];
  /** Walking and interchange intervals supplied by the planner. */
  connections?: JourneyConnection[];
  /** Total duration in minutes */
  totalDurationMin: number;
  /** Departure time of first leg (ms UTC) */
  departureTime: number;
  /** Arrival time of last leg (ms UTC) */
  arrivalTime: number;
  /** Number of transfers (0 = direct) */
  transfers: number;
  query?: JourneyQuery;
}

/** Search request payload. */
export interface JourneySearchRequest {
  /** Origin address or stop name */
  origin: string;
  /** Destination address or stop name */
  dest: string;
  /** Origin coordinates (from address selection, bypasses stop-finder) */
  originCoord?: [number, number];
  /** Destination coordinates (from address selection, bypasses stop-finder) */
  destCoord?: [number, number];
  /** Search relative to the current time or a selected local Stockholm time. */
  timeMode?: JourneyTimeMode;
  /** Local Stockholm date in YYYY-MM-DD format. */
  date?: string;
  /** Local Stockholm time in HH:mm format. */
  time?: string;
  /** Transport modes to include. Empty/undefined means all supported modes. */
  transportModes?: TransportType[];
  /** Maximum number of changes allowed by the planner. */
  maxChanges?: number;
  /** Planner route strategy. */
  routeType?: JourneyRouteType;
  /** AbortSignal for cancellation */
  signal?: AbortSignal;
}

export type SavedJourneyStatus = 'planned' | 'active' | 'completed' | 'missed';

export interface JourneyQuery {
  origin: string;
  destination: string;
  originCoord?: [number, number];
  destinationCoord?: [number, number];
  timeMode?: JourneyTimeMode;
  date?: string;
  time?: string;
  transportModes?: TransportType[];
  maxChanges?: number;
  routeType?: JourneyRouteType;
}

export type JourneyTimeMode = 'now' | 'departure' | 'arrival';
export type JourneyRouteType = 'leasttime' | 'leastinterchange' | 'leastwalking';

export interface ActiveJourneySnapshot {
  journeyId: string;
  selectedAt: number;
  startedAt?: number;
  plannedDepartureTime: number;
  plannedArrivalTime: number;
  legs: JourneyLeg[];
  connections?: JourneyConnection[];
}

/** Metadata attached to a segment when it represents a saved journey. */
export interface JourneyMeta {
  /** Original journey ID */
  journeyId: string;
  /** Origin label */
  originLabel: string;
  /** Destination label */
  destLabel: string;
  /** All legs */
  legs: JourneyLeg[];
  /** Journey-level bounds include access, interchange, and egress time. */
  departureTime?: number;
  arrivalTime?: number;
  connections?: JourneyConnection[];
  /** Total duration */
  totalDurationMin: number;
  /** Transfers count */
  transfers: number;
  query: JourneyQuery;
  status: SavedJourneyStatus;
  lastMissedAt?: number;
  /** Just-expired itinerary that can be explicitly confirmed as boarded. */
  lastMissedJourney?: ActiveJourneySnapshot;
  activeSnapshot?: ActiveJourneySnapshot;
  /** When this journey was last updated */
  updatedAt: number;
}
