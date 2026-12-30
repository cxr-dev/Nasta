import { describe, expect, it } from 'vitest';
import { releases, latestRelease, hasSeenRelease, markReleaseSeen, RELEASE_SEEN_KEY, formatReleaseDate } from './releases';

describe('release notes', () => {
  it('uses a stable new ID and ordered, bilingual release entries', () => {
    expect(new Set(releases.map(r => r.id)).size).toBe(releases.length);
    expect(releases.map(r => r.date)).toEqual(releases.map(r => r.date).sort().reverse());
    for (const release of releases) {
      expect(release.changes.length).toBeGreaterThan(0);
      expect(release.headline.en).toBeTruthy();
      expect(release.headline.sv).toBeTruthy();
      for (const item of release.changes) expect(item.description.en && item.description.sv && item.title.en && item.title.sv).toBeTruthy();
    }
  });
  it('dismisses only the current release and works with unavailable storage', () => {
    const data = new Map<string, string>([[RELEASE_SEEN_KEY, '2026-01-01']]);
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
    expect(hasSeenRelease(storage)).toBe(false);
    markReleaseSeen(storage);
    expect(hasSeenRelease(storage)).toBe(true);
    expect(data.get(RELEASE_SEEN_KEY)).toBe(latestRelease.id);
    expect(hasSeenRelease({ getItem: () => { throw new Error('Blocked'); } })).toBe(false);
    expect(() => markReleaseSeen({ setItem: () => { throw new Error('Blocked'); } })).not.toThrow();
  });
  it('formats the release date in each locale', () => {
    expect(formatReleaseDate('2026-12-30', 'sv')).toBe('30 december 2026');
    expect(formatReleaseDate('2026-12-30', 'en')).toBe('30 December 2026');
  });
});
