---
name: "Nästa"
description: "Classic and Viola designs for Stockholm SL departures; independent light and dark appearance"
colors:
  bg: "#FAF4E9"
  surface: "#FFFBF4"
  surface-emphasis: "#F0E4D3"
  surface-elevated: "#FFFCF6"
  surface-hover: "#F5E9D9"
  surface-pressed: "#EADAC6"
  accent: "#B7350A"
  accent-subtle: "rgba(183,53,10,0.10)"
  text: "#30271F"
  text-secondary: "#5C5147"
  text-muted: "#6B5F54"
  text-ghost: "#806F61"
  text-decorative: "#806F61"
  text-on-accent: "#FFFFFF"
  departure-ticket: "#FA531D"
  text-bg: "#30271F"
  text-secondary-bg: "#5C5147"
  text-muted-bg: "#6B5F54"
  border: "#E1D3C1"
  border-strong: "#CBB79F"
  border-subtle: "#E9DDCD"
  shadow-tint: "rgba(67,42,24,0.14)"
  status-on-time: "#30271F"
  status-on-time-bg: "transparent"
  status-delayed: "#956B12"
  status-delayed-bg: "#FFF7E2"
  status-cancelled: "#A94848"
  status-cancelled-bg: "#FFF0EF"
  status-info: "#356A86"
  status-info-bg: "#EEF7FA"
  journey-primary: "#B7350A"
  journey-on-primary: "#FFFFFF"
  journey-map-bg: "#F0E4D3"
  journey-map-water: "#C9D7DC"
  journey-map-road: "#FFF9F1"
  journey-map-quiet: "#D9C6AD"
  journey-secondary: "#55744F"
  dark-bg: "#171411"
  dark-surface: "#211C18"
  dark-surface-emphasis: "#2B241F"
  dark-surface-elevated: "#312821"
  dark-surface-hover: "#332921"
  dark-surface-pressed: "#3D2F25"
  dark-accent: "#FF9A70"
  dark-accent-subtle: "rgba(255,154,112,0.16)"
  dark-text: "#FFF5E9"
  dark-text-secondary: "#D5C3B1"
  dark-text-muted: "#B9A795"
  dark-text-ghost: "#9E8A78"
  dark-text-decorative: "#9E8A78"
  dark-text-on-accent: "#28150E"
  dark-departure-ticket: "#9F351B"
  dark-text-bg: "#FFF5E9"
  dark-text-secondary-bg: "#D5C3B1"
  dark-text-muted-bg: "#B9A795"
  dark-border: "#4A3B30"
  dark-border-strong: "#695544"
  dark-border-subtle: "#3B3028"
  dark-shadow-tint: "rgba(0,0,0,0.38)"
  dark-status-on-time: "#FFF5E9"
  dark-status-on-time-bg: "transparent"
  dark-status-delayed: "#E8BE70"
  dark-status-delayed-bg: "#392D1C"
  dark-status-cancelled: "#F08C84"
  dark-status-cancelled-bg: "#3D2421"
  dark-status-info: "#A8CDD2"
  dark-status-info-bg: "#203236"
  dark-journey-primary: "#FF9A70"
  dark-journey-on-primary: "#28150E"
  dark-journey-map-bg: "#2A241F"
  dark-journey-map-water: "#273A3D"
  dark-journey-map-road: "#55463A"
  dark-journey-map-quiet: "#756552"
  dark-journey-secondary: "#A6C390"
  page-work: "#2563EB"
  page-home: "#059669"
typography:
  viola-title:
    fontFamily: "'Viola', sans-serif"
    fontSize: "31px"
    fontWeight: 500
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  viola-section:
    fontFamily: "'Viola', sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1.15
    letterSpacing: "-1px"
  countdown:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "34px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "clamp(-1.8px, -0.04em, -1.2px)"
  station-countdown:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "clamp(32px, 4vw, 40px)"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "clamp(-1.8px, -0.04em, -1.2px)"
  headline:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "22px"
    fontWeight: 700
    letterSpacing: "-0.02em"
  label:
    fontFamily: "'Satoshi', 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  search-input:
    fontFamily: "'Satoshi', 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "16px"
rounded:
  sm: "10px"
  md: "16px"
  lg: "22px"
  full: "999px"
spacing:
  page-gutter: "16px"
  page-gutter-tablet: "24px"
  transit-card-padding-inline: "14px"
  sheet-padding-inline: "16px"
components:
  departure-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  departure-card-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-text}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.sm}"
    padding: "14px 24px"
  button-primary-dark:
    backgroundColor: "{colors.dark-accent}"
    textColor: "{colors.dark-text-on-accent}"
    rounded: "{rounded.sm}"
    padding: "14px 24px"
  button-confirm:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.md}"
    padding: "14px"
  notice-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    rounded: "10px"
    padding: "9px 12px"
  header-action:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    size: "44px"
  surface-control:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    size: "44px"
  search-input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
  disruption-pill:
    backgroundColor: "{colors.status-delayed}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.md}"
    padding: "2px 7px"
  station-card:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    padding: "12px 14px"
  skeleton:
    rounded: "{rounded.sm}"
---

# Design System: Nästa

<!-- impeccable:design-map -->

## Overview

**Creative North Star: "The Departure Board"**

Nästa takes its cue from a departure board: clear service identity, a dominant countdown, and calm status information. The interface is mobile-first and deliberately restrained. Light, Dark, and System are supported; System follows the operating system. Flat transit cards use borders and tonal separation, while dialogs and feedback surfaces have their own documented depth treatment.

Settings → Themes separates **Design** (Classic / Viola) from **Appearance** (System / Light / Dark). Classic is the default and preserves the original layout and neutral palettes. Viola is opt-in: the Rådhuset photo, warm paper panel, real nearby map, orange departure ticket, and three-action navigation dock follow the warm-map prototype in `prototypes/nasta/`.

## Colors

Use CSS variables from src/themes.ts. Unsuffixed frontmatter colors describe Light; dark-prefixed colors describe Dark. Apply the same semantic role in both themes. Dark prefixes are documentation names; runtime CSS keeps the same semantic variable names. Source: src/themes.ts. page-work/page-home are static indicators from App.svelte. Sidecar ramps are illustrative.

The frontmatter palette describes Viola. Classic uses `LIGHT_TOKENS` / `DARK_TOKENS`; Viola uses `VIOLA_LIGHT_TOKENS` / `VIOLA_DARK_TOKENS`. `applyTheme` updates every palette token and radius together to prevent colors from leaking between designs.

## Typography

The primary departure countdown is the largest number within its card. Keep secondary clock times and service labels smaller; preserve the documented route and station variants. Current page title: 30px/900; route countdown: 34px/900, growing on tablets; station countdown: clamp(32px, 4vw, 40px). Neue Machina display, Satoshi body. PageHeader.svelte is a legacy variant, not the active header.

Those display rules describe Classic. Viola uses the local DM Sans font as `Viola`, including controls, with a 31px/500 photo headline (38px on tablets), 18px/600 section headings, and 24px ticket countdown and departure clock. Nested route-stop headings use the same family at weight 600. Nearby labels use 11px text and semantic transport symbols. Times use tabular numerals.

## Layout

Phone: 480px maximum shell, 16px gutter, stacked sections. At 768px: 820px shell, 24px gutter, two-column section grid. Tablet landscape page titles are 24px. Shared Sheet: full-height phone surface, centered tablet dialog.

## Elevation & Depth

Standard departure cards rest on a surface with a thin border and no drop shadow. Floating dialogs and feedback surfaces use their documented exceptions. Stack: sticky 100, overlay 300, dialog 400, toast 500. See full reference and sidecar for actual shadows and reduced-motion behavior.

## Shapes

Shared scale: 8/12/14px and full. Notice bars use 10px; desktop shared Sheet uses 28px. These exceptions do not change standard card radii.

Viola uses a 10/16/22px shared scale. Its prototype-specific paper panel is 25px at the top, map is 22px, ticket is 21px, and dock is pill-shaped. Photo and paper reach the shell edges; the map has 14px phone gutters and 24px tablet gutters. The entire saved-page surface scrolls, keeping lower departures reachable beneath the fixed dock.

Viola shows saved departures and journeys before the supporting map. The map labels its center as a saved departure stop, or the current location when no saved coordinate is available. Selecting a marker updates that stop's preview; it does not change the saved page. Expand opens the same map fullscreen and returns to the same selection. Browse stops opens Nearby, where location is opt-in and stops are ranked around the user's position.

## Components

Use the current SegmentDepartures header, DepartureRow route grid, StationDepartureCard station variant, and shared Sheet/SurfaceControl. Status uses semantic aliases and words/icons. Inputs and buttons have component-specific sizes, radii, focus, disabled, and press states. Reduced motion removes spatial effects where supported while retaining short fades. Existing exceptions are observations, not new permissions.

## Do's and Don'ts

- Do use semantic CSS variables for backgrounds, text, status, borders, and interactive states in both themes.
- Do use --text-on-accent for text on accent-filled controls, including Dark mode.
- Do keep status meaning visible in words or icons as well as color.
- Do preserve visible keyboard focus and the actual component-specific touch targets.
- Do verify phone and tablet layouts in both themes after changing shared tokens or components.
- Do keep reduced-motion feedback short and remove spatial movement where the component provides a reduced-motion path.
- Don't use gradient text, decorative side-stripe borders, or decorative glass.
- Don't copy literal Light palette colors into theme-aware component CSS.
- Don't use --text-primary; the existing primary foreground token is --text.
- Don't add --radius-xl; use the established scale or an explicitly documented component-specific radius.
- Don't turn existing visual exceptions into permission for new decorative styles.
- Don't gate useful content behind an entrance animation or class-triggered visibility transition.
- Don't present loading, stale, error, and empty data as equivalent states.

Full: .impeccable/design-full.md (read the relevant section for component states, source evidence, and existing exceptions).
