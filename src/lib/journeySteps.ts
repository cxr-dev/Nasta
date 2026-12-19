import type { ActiveJourneySnapshot, JourneyConnection, JourneyLeg } from '../types/journey';

export type JourneyStep =
  | { kind: 'approach' | 'transfer'; leg: JourneyLeg; connection?: JourneyConnection }
  | { kind: 'board' | 'alight'; leg: JourneyLeg }
  | { kind: 'final-walk'; connection: JourneyConnection };

export function buildJourneySteps(plan: ActiveJourneySnapshot): JourneyStep[] {
  return plan.legs.flatMap<JourneyStep>((leg, index) => {
    const connections = plan.connections ?? [];
    const steps: JourneyStep[] = [
      { kind: index === 0 ? 'approach' : 'transfer', leg,
        connection: connections.find(connection => connection.beforeLegIndex === index) },
      { kind: 'board', leg },
      { kind: 'alight', leg },
    ];
    if (index === plan.legs.length - 1) {
      // Preserve every explicit final walk; planner intervals can be split.
      for (const connection of connections) {
        if (connection.beforeLegIndex === plan.legs.length && connection.kind === 'walk') {
          steps.push({ kind: 'final-walk', connection });
        }
      }
    }
    return steps;
  });
}

const KEY_PREFIX = 'nasta:journey-progress:v1:';

export function journeyProgressKey(segmentId: string): string {
  return KEY_PREFIX + segmentId;
}

function snapshotId(plan: ActiveJourneySnapshot): string {
  return JSON.stringify([plan.journeyId, plan.selectedAt, plan.startedAt ?? null]);
}

/** A time change never advances steps. Only an explicit user confirmation does. */
export function readConfirmedJourneyProgress(storage: Storage, key: string, plan: ActiveJourneySnapshot, stepCount: number): number {
  try {
    const raw = storage.getItem(key);
    if (!raw) return 0;
    const entry = JSON.parse(raw);
    return entry.snapshot === snapshotId(plan) && Number.isInteger(entry.step) && entry.step >= 0 && entry.step <= stepCount
      ? entry.step : 0;
  } catch {
    return 0;
  }
}

export function saveConfirmedJourneyProgress(storage: Storage, key: string, plan: ActiveJourneySnapshot, step: number): void {
  try { storage.setItem(key, JSON.stringify({ snapshot: snapshotId(plan), step })); }
  catch { /* Keep in-memory progress if storage is restricted. */ }
}

export function clearConfirmedJourneyProgress(storage: Storage, key: string): void {
  try { storage.removeItem(key); }
  catch { /* Storage is optional. */ }
}
