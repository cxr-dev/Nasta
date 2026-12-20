import { describe, expect, it } from 'vitest';
import { findVerifiedPlatformAdvice, verifiedPlatformExitChoices, type VerifiedPlatformAdvice } from './platformPosition';

const sample: VerifiedPlatformAdvice = {
  stationId: 'station-1',
  platformId: 'platform-2',
  line: '14',
  directionId: 'terminal-3',
  kind: 'transfer',
  targetId: 'platform-4',
  position: 'front',
  targetLabel: 'Linje 17',
  sourceUrl: 'https://example.test/fictional-test-data',
  validUntil: '2027-01-01',
};
const now = Date.parse('2026-12-19');

describe('verified platform advice', () => {
  it('only accepts exact matches for alighting platform, direction and target', () => {
    expect(findVerifiedPlatformAdvice(sample, [sample], now)).toEqual(sample);
    expect(findVerifiedPlatformAdvice({ ...sample, stationId: 'another' }, [sample], now)).toBeUndefined();
    expect(findVerifiedPlatformAdvice({ ...sample, platformId: 'another' }, [sample], now)).toBeUndefined();
    expect(findVerifiedPlatformAdvice({ ...sample, directionId: 'another' }, [sample], now)).toBeUndefined();
    expect(findVerifiedPlatformAdvice({ ...sample, targetId: 'another' }, [sample], now)).toBeUndefined();
    expect(findVerifiedPlatformAdvice({ ...sample, targetId: undefined }, [sample], now)).toBeUndefined();
    expect(findVerifiedPlatformAdvice({ ...sample, kind: 'exit' }, [sample], now)).toBeUndefined();
  });

  it('never promotes an unreviewed, expired or ambiguous case', () => {
    expect(findVerifiedPlatformAdvice(sample)).toBeUndefined();
    expect(findVerifiedPlatformAdvice(sample, [sample], Date.parse('2027-01-01'))).toBeUndefined();
    expect(findVerifiedPlatformAdvice(sample, [sample, { ...sample, position: 'back' }], now)).toBeUndefined();
  });
});

describe('Slussen exit pilot', () => {
  const match = {
    stationId: '9021001001011000',
    platformId: '9025001000002012',
    line: '13',
    directionId: '18002781',
    approachPlatformId: '9025001000002022',
  };

  it('only offers the named exit for the reviewed platform, route and approach', () => {
    const [exit] = verifiedPlatformExitChoices(match, now) ?? [];
    expect(exit).toMatchObject({ kind: 'exit', targetId: 'slussen-gotgatan-hokens-gata' });
    expect(findVerifiedPlatformAdvice(exit, undefined, now)).toMatchObject({
      position: 'front', targetLabel: 'Götgatan/Hökens gata',
    });
    expect(verifiedPlatformExitChoices({ ...match, directionId: '18002780' }, now)).toBeUndefined();
    expect(verifiedPlatformExitChoices({ ...match, platformId: '9025001000002011' }, now)).toBeUndefined();
    expect(verifiedPlatformExitChoices({ ...match, approachPlatformId: undefined }, now)).toBeUndefined();
    expect(verifiedPlatformExitChoices({ ...match, line: '14' }, now)).toBeUndefined();
    expect(verifiedPlatformExitChoices(match, Date.parse('2027-03-20'))).toBeUndefined();
  });
});
