import type { PlatformAdviceContext, PlatformPosition } from '../types/journey';

export interface VerifiedPlatformAdvice extends PlatformAdviceContext {
  position: PlatformPosition;
  targetLabel: string;
  sourceUrl: `https://${string}`;
  directionSourceUrl?: `https://${string}`;
  /** Review deadline, as an ISO date (UTC). */
  validUntil: string;
}

// Each entry must independently justify the actual track, direction and target.
// Station maps alone do not establish where the relevant train doors stop.
const VERIFIED_CASES: readonly VerifiedPlatformAdvice[] = [{
  // Journey Planner confirmed these exact platform and terminal IDs, with
  // Gamla stan immediately before Slussen. Trafikförvaltningen’s Tri Tub
  // defines this approach as southbound; Region Stockholm places Götgatan/
  // Hökens gata at Slussen’s southern end. No door number or time is assumed.
  stationId: '9021001001011000',
  platformId: '9025001000002012',
  line: '13',
  directionId: '18002781',
  approachPlatformId: '9025001000002022',
  kind: 'exit',
  targetId: 'slussen-gotgatan-hokens-gata',
  position: 'front',
  targetLabel: 'Götgatan/Hökens gata',
  sourceUrl: 'https://www.regionstockholm.se/nyheter/2026/07/tillfalliga-entren-pa-ryssgarden-stanger/',
  directionSourceUrl: 'https://rtcon.se/downloads/tri/Tri%20Tub%20v5%20fr%C3%A5n%20230101.pdf#page=14',
  validUntil: '2027-03-20',
}];

export function findVerifiedPlatformAdvice(
  context: Partial<PlatformAdviceContext> | null | undefined,
  cases: readonly VerifiedPlatformAdvice[] = VERIFIED_CASES,
  now = Date.now(),
): VerifiedPlatformAdvice | undefined {
  if (!context?.stationId || !context.platformId || !context.line || !context.directionId || !context.kind || !context.targetId) return;
  const matches = cases.filter(row =>
    row.stationId === context.stationId && row.platformId === context.platformId &&
    row.line === context.line && row.directionId === context.directionId &&
    row.approachPlatformId === context.approachPlatformId &&
    row.kind === context.kind && row.targetId === context.targetId &&
    row.targetLabel.trim() && row.sourceUrl.startsWith('https://') &&
    Date.parse(row.validUntil) > now,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Exact choices only; the user must explicitly pick the destination exit. */
export function verifiedPlatformExitChoices(
  context: Omit<PlatformAdviceContext, 'kind' | 'targetId'>,
  now = Date.now(),
): PlatformAdviceContext[] | undefined {
  const choices = VERIFIED_CASES.filter(row => row.kind === 'exit').flatMap(row => {
    const candidate: PlatformAdviceContext = { ...context, kind: 'exit', targetId: row.targetId };
    return findVerifiedPlatformAdvice(candidate, VERIFIED_CASES, now) ? [candidate] : [];
  });
  return choices.length > 0 ? choices : undefined;
}
