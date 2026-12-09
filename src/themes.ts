export type ThemePreference = 'system' | 'light' | 'dark';
export type DesignPreference = 'classic' | 'viola';
export type ResolvedTheme = 'light' | 'dark';

type ThemeTokens = Record<string, string>;

/** WCAG 2.1 relative luminance for six-digit sRGB hex colors. */
export function wcagLuminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function wcagContrast(a: string, b: string): number {
  const first = wcagLuminance(a);
  const second = wcagLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export function needsLightText(hex: string): boolean {
  return wcagLuminance(hex) < 0.179;
}

const LIGHT_TOKENS: ThemeTokens = {
  '--bg': '#F7F7F5',
  '--surface': '#FFFFFF',
  '--surface-emphasis': '#F0F0ED',
  '--surface-elevated': '#FFFFFF',
  '--surface-hover': '#F3F3F0',
  '--surface-pressed': '#EDEDE9',
  '--accent': '#171717',
  '--accent-subtle': 'rgba(23,23,23,0.08)',
  '--text': '#171717',
  '--text-secondary': '#4F4F4B',
  '--text-muted': '#6B6B66',
  '--text-ghost': '#8A8A84',
  '--text-decorative': '#8A8A84',
  '--text-on-accent': '#FFFFFF',
  '--text-bg': '#171717',
  '--text-secondary-bg': '#4F4F4B',
  '--text-muted-bg': '#6B6B66',
  '--border': '#D8D8D3',
  '--border-strong': '#B9B9B2',
  '--border-subtle': '#D8D8D3',
  '--shadow-tint': 'rgba(23,23,23,0.10)',
  '--status-on-time': '#171717',
  '--status-on-time-bg': 'transparent',
  '--status-delayed': '#956B12',
  '--status-delayed-bg': '#FFF7E2',
  '--status-cancelled': '#A94848',
  '--status-cancelled-bg': '#FFF0EF',
  '--status-info': '#356A86',
  '--status-info-bg': '#EEF7FA',
  '--journey-primary': '#2563EB',
  '--journey-on-primary': '#FFFFFF',
  '--journey-map-bg': '#EEF2F3',
  '--journey-map-water': '#DCECF4',
  '--journey-map-road': '#C7D0D1',
  '--journey-map-quiet': '#AAB6B8',
  '--journey-secondary': '#16815A',
};

const DARK_TOKENS: ThemeTokens = {
  '--bg': '#111211',
  '--surface': '#1B1C1A',
  '--surface-emphasis': '#252622',
  '--surface-elevated': '#2A2B27',
  '--surface-hover': '#242521',
  '--surface-pressed': '#2B2C28',
  '--accent': '#F5F5F0',
  '--accent-subtle': 'rgba(245,245,240,0.12)',
  '--text': '#F5F5F0',
  '--text-secondary': '#C2C3BB',
  '--text-muted': '#A7A89F',
  '--text-ghost': '#82837C',
  '--text-decorative': '#82837C',
  '--text-on-accent': '#111211',
  '--text-bg': '#F5F5F0',
  '--text-secondary-bg': '#C2C3BB',
  '--text-muted-bg': '#A7A89F',
  '--border': '#3A3B36',
  '--border-strong': '#565850',
  '--border-subtle': '#3A3B36',
  '--shadow-tint': 'rgba(0,0,0,0.35)',
  '--status-on-time': '#F5F5F0',
  '--status-on-time-bg': 'transparent',
  '--status-delayed': '#D5AD55',
  '--status-delayed-bg': '#302817',
  '--status-cancelled': '#D47A76',
  '--status-cancelled-bg': '#321F1E',
  '--status-info': '#8DB8CC',
  '--status-info-bg': '#1E2B30',
  '--journey-primary': '#78A9FF',
  '--journey-on-primary': '#111211',
  '--journey-map-bg': '#202522',
  '--journey-map-water': '#253C45',
  '--journey-map-road': '#454B45',
  '--journey-map-quiet': '#69716A',
  '--journey-secondary': '#7AC9A4',
};

const VIOLA_LIGHT_TOKENS: ThemeTokens = {
  '--bg': '#FAF4E9',
  '--surface': '#FFFBF4',
  '--surface-emphasis': '#F0E4D3',
  '--surface-elevated': '#FFFCF6',
  '--surface-hover': '#F5E9D9',
  '--surface-pressed': '#EADAC6',
  '--accent': '#B7350A',
  '--accent-subtle': 'rgba(183,53,10,0.10)',
  '--text': '#30271F',
  '--text-secondary': '#5C5147',
  '--text-muted': '#6B5F54',
  '--text-ghost': '#806F61',
  '--text-decorative': '#806F61',
  '--text-on-accent': '#FFFFFF',
  '--text-bg': '#30271F',
  '--text-secondary-bg': '#5C5147',
  '--text-muted-bg': '#6B5F54',
  '--border': '#E1D3C1',
  '--border-strong': '#CBB79F',
  '--border-subtle': '#E9DDCD',
  '--shadow-tint': 'rgba(67,42,24,0.14)',
  '--status-on-time': '#30271F',
  '--status-on-time-bg': 'transparent',
  '--status-delayed': '#956B12',
  '--status-delayed-bg': '#FFF7E2',
  '--status-cancelled': '#A94848',
  '--status-cancelled-bg': '#FFF0EF',
  '--status-info': '#356A86',
  '--status-info-bg': '#EEF7FA',
  '--journey-primary': '#B7350A',
  '--journey-on-primary': '#FFFFFF',
  '--journey-map-bg': '#F0E4D3',
  '--journey-map-water': '#C9D7DC',
  '--journey-map-road': '#FFF9F1',
  '--journey-map-quiet': '#D9C6AD',
  '--journey-secondary': '#55744F',
  '--departure-ticket': '#FA531D',
  '--departure-ticket-text': '#301006',
};

const VIOLA_DARK_TOKENS: ThemeTokens = {
  '--bg': '#171411',
  '--surface': '#211C18',
  '--surface-emphasis': '#2B241F',
  '--surface-elevated': '#312821',
  '--surface-hover': '#332921',
  '--surface-pressed': '#3D2F25',
  '--accent': '#FF9A70',
  '--accent-subtle': 'rgba(255,154,112,0.16)',
  '--text': '#FFF5E9',
  '--text-secondary': '#D5C3B1',
  '--text-muted': '#B9A795',
  '--text-ghost': '#9E8A78',
  '--text-decorative': '#9E8A78',
  '--text-on-accent': '#28150E',
  '--text-bg': '#FFF5E9',
  '--text-secondary-bg': '#D5C3B1',
  '--text-muted-bg': '#B9A795',
  '--border': '#4A3B30',
  '--border-strong': '#695544',
  '--border-subtle': '#3B3028',
  '--shadow-tint': 'rgba(0,0,0,0.38)',
  '--status-on-time': '#FFF5E9',
  '--status-on-time-bg': 'transparent',
  '--status-delayed': '#E8BE70',
  '--status-delayed-bg': '#392D1C',
  '--status-cancelled': '#F08C84',
  '--status-cancelled-bg': '#3D2421',
  '--status-info': '#A8CDD2',
  '--status-info-bg': '#203236',
  '--journey-primary': '#FF9A70',
  '--journey-on-primary': '#28150E',
  '--journey-map-bg': '#2A241F',
  '--journey-map-water': '#273A3D',
  '--journey-map-road': '#55463A',
  '--journey-map-quiet': '#756552',
  '--journey-secondary': '#A6C390',
  '--departure-ticket': '#9F351B',
  '--departure-ticket-text': '#FFF8EE',
};

const TOKENS: Record<ResolvedTheme, ThemeTokens> = {
  light: LIGHT_TOKENS,
  dark: DARK_TOKENS,
};

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  return preference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : preference;
}

export function getSystemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Apply the small, hand-authored semantic palette to the document root. */
export function applyTheme(theme: ResolvedTheme, design: DesignPreference = 'classic'): void {
  const resolved = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  const tokens = design === 'viola'
    ? (resolved === 'dark' ? VIOLA_DARK_TOKENS : VIOLA_LIGHT_TOKENS)
    : TOKENS[resolved];
  root.dataset.design = design;
  root.dataset.theme = resolved;
  root.style.backgroundColor = tokens['--bg'];
  root.style.setProperty('--radius-sm', design === 'viola' ? '10px' : '8px');
  root.style.setProperty('--radius-md', design === 'viola' ? '16px' : '12px');
  root.style.setProperty('--radius-lg', design === 'viola' ? '22px' : '14px');
  root.style.setProperty('--departure-ticket', tokens['--departure-ticket'] ?? tokens['--surface']);
  root.style.setProperty('--departure-ticket-text', tokens['--departure-ticket-text'] ?? tokens['--text']);
  root.style.colorScheme = resolved;

  for (const [name, value] of Object.entries(tokens)) {
    root.style.setProperty(name, value);
  }

  // Existing components use these names for domain states. Keep them as
  // explicit aliases while the domain model remains info/warning/critical.
  root.style.setProperty('--color-success', tokens['--status-on-time']);
  root.style.setProperty('--color-success-subtle', tokens['--status-on-time-bg']);
  root.style.setProperty('--color-success-bg', tokens['--status-on-time-bg']);
  root.style.setProperty('--color-warning', tokens['--status-delayed']);
  root.style.setProperty('--color-warning-subtle', tokens['--status-delayed-bg']);
  root.style.setProperty('--color-warning-bg', tokens['--status-delayed-bg']);
  root.style.setProperty('--color-critical', tokens['--status-cancelled']);
  root.style.setProperty('--color-critical-subtle', tokens['--status-cancelled-bg']);
  root.style.setProperty('--color-critical-bg', tokens['--status-cancelled-bg']);
  root.style.setProperty('--color-error', tokens['--status-cancelled']);
  root.style.setProperty('--color-error-subtle', tokens['--status-cancelled-bg']);
  root.style.setProperty('--color-error-bg', tokens['--status-cancelled-bg']);
  root.style.setProperty('--color-info', tokens['--status-info']);
  root.style.setProperty('--color-info-subtle', tokens['--status-info-bg']);
  root.style.setProperty('--color-info-bg', tokens['--status-info-bg']);

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = tokens['--bg'];
}

export function previewStyle(theme: ResolvedTheme, design: DesignPreference = 'classic'): string {
  const tokens = design === 'viola'
    ? (theme === 'dark' ? VIOLA_DARK_TOKENS : VIOLA_LIGHT_TOKENS)
    : TOKENS[theme];
  return [
    `--preview-bg:${tokens['--bg']}`,
    `--preview-surface:${tokens['--surface']}`,
    `--preview-accent:${tokens['--accent']}`,
    `--preview-accent-subtle:${tokens['--accent-subtle']}`,
    `--preview-text:${tokens['--text']}`,
    `--preview-text-secondary:${tokens['--text-secondary']}`,
    `--preview-text-muted:${tokens['--text-muted']}`,
    `--preview-border:${tokens['--border']}`,
  ].join(';') + ';';
}

export const THEMES: Array<{ id: ResolvedTheme; name: string }> = [
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
];

export const THEME_TOKENS = TOKENS;
