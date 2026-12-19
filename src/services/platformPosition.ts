import type { PlatformAdviceContext, PlatformPosition } from '../types/journey';

export interface VerifiedPlatformAdvice extends PlatformAdviceContext {
  position: PlatformPosition;
  targetLabel: string;
  sourceUrl: `https://${string}`;
  /** Review deadline, as an ISO date (UTC). */
  validUntil: string;
}

// Each entry must independently justify the actual track, direction and target.
// Station maps alone do not establish where the relevant train doors stop.
const VERIFIED_CASES: readonly VerifiedPlatformAdvice[] = [];

export function findVerifiedPlatformAdvice(
  context: Partial<PlatformAdviceContext> | null | undefined,
  cases: readonly VerifiedPlatformAdvice[] = VERIFIED_CASES,
  now = Date.now(),
): VerifiedPlatformAdvice | undefined {
  if (!context?.stationId || !context.platformId || !context.line || !context.directionId || !context.kind || !context.targetId) return;
  const matches = cases.filter(row =>
    row.stationId === context.stationId && row.platformId === context.platformId &&
    row.line === context.line && row.directionId === context.directionId &&
    row.kind === context.kind && row.targetId === context.targetId &&
    row.targetLabel.trim() && row.sourceUrl.startsWith('https://') &&
    Date.parse(row.validUntil) > now,
  );
  return matches.length === 1 ? matches[0] : undefined;
}
