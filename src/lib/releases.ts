import type { Locale } from './i18n';

export type ReleaseChange = {
  icon: 'news' | 'phone' | 'journey';
  title: Record<Locale, string>;
  description: Record<Locale, string>;
};
export type Release = {
  /** Stable ID for a user-facing release, not a build or scheduled data refresh. */
  id: string;
  date: string;
  headline: Record<Locale, string>;
  changes: readonly ReleaseChange[];
};

// Newest first. Add each user-facing release here before publishing.
export const releases: readonly Release[] = [
  {
    id: '2026-12-30',
    date: '2026-12-30',
    headline: { sv: 'Enklare att följa Nästa', en: 'Keep up with Nästa' },
    changes: [
      {
        icon: 'news',
        title: { sv: 'Nytt i Nästa', en: 'What’s new in Nästa' },
        description: {
          sv: 'Se de viktigaste förbättringarna när en ny version är installerad. Den här vyn visas en gång per uppdatering.',
          en: 'See the most important improvements once a new version is installed. This sheet appears only once per release.',
        },
      },
      {
        icon: 'journey',
        title: { sv: 'Alla uppdateringar på ett ställe', en: 'All updates in one place' },
        description: {
          sv: 'I Inställningar hittar du uppdateringshistoriken och datumet för den senaste versionen.',
          en: 'Open Settings to find release history and the date of the latest version.',
        },
      },
    ],
  },
  {
    id: '2026-12-21',
    date: '2026-12-21',
    headline: { sv: 'Smidigare på iPhone', en: 'Smoother on iPhone' },
    changes: [
      {
        icon: 'phone',
        title: { sv: 'Bättre plats för navigering', en: 'More room for navigation' },
        description: {
          sv: 'Den nedersta menyn på hemskärmsappen har anpassats till iPhones säkra område.',
          en: 'The bottom navigation in the Home Screen app respects the iPhone safe area.',
        },
      },
    ],
  },
];

export const latestRelease = releases[0];
export const RELEASE_SEEN_KEY = 'nasta_release_seen';
let seenInSession: string | undefined;

export function hasSeenRelease(storage?: Pick<Storage, 'getItem'>): boolean {
  if (seenInSession === latestRelease.id) return true;
  try {
    return (storage ?? localStorage).getItem(RELEASE_SEEN_KEY) === latestRelease.id;
  } catch {
    // Do not prevent the app from loading when browser storage is restricted.
    return false;
  }
}

export function markReleaseSeen(storage?: Pick<Storage, 'setItem'>): void {
  if (!storage) seenInSession = latestRelease.id;
  try {
    (storage ?? localStorage).setItem(RELEASE_SEEN_KEY, latestRelease.id);
  } catch { /* keep the in-memory dismissal for this session */ }
}

export function formatReleaseDate(date: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}
